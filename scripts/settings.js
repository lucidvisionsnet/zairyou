/** This script manages content on settings.html. */

import { Database  } from "./database.js";
import { Constants } from "./constants.js";

const Settings = {
  db: null,

  async init() {
    this.db = await Database.init();
    await this.load_saved_settings();
    this.attach_event_listeners();
  },

  async load_saved_settings() {
    const settings = await this.get_all_settings();

    const batch_size = settings.default_batch_size || Constants.DEFAULT_BATCH_SIZE;
    document.getElementById("default-batch-size").value = batch_size;

    const incorrect_behavior = settings.incorrect_behavior || Constants.DEFAULT_INCORRECT_BEHAVIOR;
    document.getElementById("incorrect-behavior").value = incorrect_behavior;

    if (settings.repo_username) {
      document.getElementById("remote-username").value = settings.repo_username;
    }
    if (settings.repo_name) {
      document.getElementById("remote-repo").value = settings.repo_name;
    }
  },

  async get_all_settings() {
    return new Promise((resolve) => {
      const tx = Database.get_transaction(this.db, ["settings"]);
      const store = tx.objectStore("settings");
      const req = store.getAll();
      req.onsuccess = () => {
        const result = {};
        req.result.forEach(item => result[item.key] = item.value);
        resolve(result);
      };
    });
  },

  attach_event_listeners() {
    document.getElementById("btn-save-settings").addEventListener("click", () => this.save_settings());
    document.getElementById("btn-push").addEventListener("click", () => this.push_to_remote());
    document.getElementById("btn-pull").addEventListener("click", () => this.pull_from_remote());
    document.getElementById("btn-import").addEventListener("click", () => this.import_from_local_file());
    document.getElementById("btn-export").addEventListener("click", () => this.export_user_state());
    document.getElementById("btn-delete").addEventListener("click", () => this.delete_all_local_data());
    document.getElementById("status-close").addEventListener("click", () => this.hide_status());
  },

  async save_settings() {
    const batch_size = parseInt(document.getElementById("default-batch-size").value);
    const incorrect_behavior = document.getElementById("incorrect-behavior").value;
    const username = document.getElementById("remote-username").value.trim();
    const repo = document.getElementById("remote-repo").value.trim();

    await this.save_setting("default_batch_size", batch_size);
    await this.save_setting("incorrect_behavior", incorrect_behavior);
    await this.save_setting("repo_username", username);
    await this.save_setting("repo_name", repo);

    this.show_status("Settings updated.", "success");
  },

  async save_setting(key, value) {
    return new Promise((resolve) => {
      const tx = Database.get_transaction(this.db, ["settings"], "readwrite");
      tx.objectStore("settings").put({ key, value });
      tx.oncomplete = resolve;
    });
  },

  async push_to_remote() {
    const token = document.getElementById("remote-token").value.trim();
    const username = document.getElementById("remote-username").value.trim();
    const repo = document.getElementById("remote-repo").value.trim();

    if (!token || !username || !repo) {
      this.show_status("Token, username, and repo name are required to push remote state.", "error");
      return;
    }

    this.show_status("Pushing to remote...", "info");

    try {
      const user_state = await this.build_user_state();
      const sha = await this.get_remote_file_sha(username, repo, token);

      const encoder = new TextEncoder();
      const byte_array = encoder.encode(JSON.stringify(user_state, null, 2));
      const base64_content = btoa(String.fromCharCode(...byte_array));

      const URL = `https://api.github.com/repos/${username}/${repo}/contents/user_state.json`;
      const response = await fetch(URL, {
        method: "PUT",
        headers: {
          "Authorization": `token ${token}`,
          "Accept": "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: "Update user_state.json",
          content: base64_content,
          sha: sha
        })
      });

      if (response.ok) {
        this.show_status("Pushed state to remote.", "success");
      } else {
        const error = await response.json();
        throw new Error(error.message || "Push to remote failed.");
      }
    } catch (err) {
      console.error(err);
      this.show_status(`Pushing to remote failed: ${err.message}`, "error");
    }
  },

  /**
   * @return {Object} - The user state in `user_state.json` compatible form.
   */
  async build_user_state() {
    const user_kanji_list = await Database.get_all_user_kanji_states(this.db);
    const settings_data = await this.get_all_settings();
    const local_last_updated = await Database.get_user_state_last_update_time(this.db) || new Date().toISOString();

    const user_state = {
      last_updated: local_last_updated,
      repo_username: settings_data.repo_username || "",
      repo_name: settings_data.repo_name || "",
      default_batch_size: settings_data.default_batch_size || Constants.DEFAULT_BATCH_SIZE,
      kanji: {}
    };

    user_kanji_list.forEach(item => {
      user_state.kanji[item.literal] = {
        interval_id: item.interval_id,
        previous_interval_id: item.previous_interval_id || null,
        last_reviewed: item.last_reviewed || null,
        available_at: item.available_at || null
      };
    });

    return user_state;
  },

  /**
   * @param {string} username - The username owning a remote repo.
   * @param {string} repo - The name of the remote repo.
   * @param {string} token - A token with read rights on the remote repo
   *
   * @return {string|null} The remote user state file SHA or null on error.
   */
  async get_remote_file_sha(username, repo, token) {
    try {
      const URL = `https://api.github.com/repos/${username}/${repo}/contents/user_state.json`;
      const res = await fetch(URL, {
        headers: {
          "Authorization": `token ${token}`,
        }
      });

      if (res.ok) {
        const data = await res.json();
        return data.sha;
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  async pull_from_remote() {
    const token = document.getElementById("remote-token").value.trim();
    const username = document.getElementById("remote-username").value.trim();
    const repo = document.getElementById("remote-repo").value.trim();

    if (!token || !username || !repo) {
      this.show_status("Token, username, and repo name are required to pull remote state.", "error");
      return;
    }

    this.show_status("Pulling from remote...", "info");

    try {
      const URL = `https://api.github.com/repos/${username}/${repo}/contents/user_state.json`;
      const response = await fetch(URL, {
        headers: {
          "Authorization": `token ${token}`,
          "Accept": "application/vnd.github.v3+json",
        }
      });

      if (!response.ok) { throw new Error(`Failed to fetch file from remote: ${URL}`); }

      const data = await response.json();
      const binary_string = atob(data.content);
      const bytes = Uint8Array.from(binary_string, char => char.charCodeAt(0));
      const content = JSON.parse(new TextDecoder().decode(bytes));

      const force_import = document.getElementById("force-import-remote").checked;
      const ok = await this.import_user_state(content, force_import, "remote-sync-status");
      if (ok) {
        this.show_status("Imported state from remote.", "success");
      }
    } catch (err) {
      console.error(err);
      this.show_status(`Loading from remote failed: ${err.message}`, "error");
    }
  },

  async import_from_local_file() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) { return; }
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const user_state = JSON.parse(event.target.result);
          const force_import = document.getElementById("force-import-local").checked;
          const ok = await this.import_user_state(user_state, force_import, "local-sync-status");
          if (ok) {
            this.show_status("Imported state from local file.", "success");
          }
        } catch (err) {
          console.error(`settings: failed to import state from file: ${err}`);
          this.show_status("Invalid JSON file.", "error");
        }
      };
      reader.readAsText(file);
    };
    input.click();
  },

  /** @return {bool} `true` if importing succeeded. */
  async import_user_state(imported_state, force_import, status_id) {
    const local_last_updated = await Database.get_user_state_last_update_time(this.db);
    const imported_last_updated = imported_state.last_updated;

    if (!force_import && local_last_updated && imported_last_updated) {
      if (new Date(imported_last_updated) <= new Date(local_last_updated)) {
        this.show_status("Imported state is not newer than local state. Import halted.", "error");
        return false;
      }
    }

    const tx = Database.get_transaction(this.db, ["user_kanji", "settings", "metadata"], "readwrite");

    const user_kanji_store = tx.objectStore("user_kanji");
    try {
      await Database.clear_object_store(user_kanji_store);
    } catch (error) {
      this.show_status("Failed to clear existing user progress.", "error");
      return false;
    }

    for (const [literal, state] of Object.entries(imported_state.kanji || {})) {
      user_kanji_store.put({
        literal,
        interval_id: state.interval_id,
        previous_interval_id: state.previous_interval_id,
        last_reviewed: state.last_reviewed,
        available_at: state.available_at
      });
    }

    if (imported_state.default_batch_size) {
      const settings_store = tx.objectStore("settings");
      settings_store.put({ key: "default_batch_size", value: imported_state.default_batch_size });
    }

    const metadata_store = tx.objectStore("metadata");
    metadata_store.put({
      key: "user_state_last_updated_at",
      value: imported_last_updated || new Date().toISOString()
    });

    await new Promise(resolve => tx.oncomplete = resolve);
    this.show_status("State loaded successfully.", "success");

    return true;
  },

  async export_user_state() {
    try {
      const user_state = await this.build_user_state();

      const json_string = JSON.stringify(user_state, null, 2);
      const blob = new Blob([json_string], { type: "application/json" });
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = "user_state.json";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      URL.revokeObjectURL(url);

      this.show_status("user_state.json downloaded successfully.", "success");
    } catch (err) {
      console.error(`settings: failed to export user state: ${err}`);
      this.show_status("Failed to export user state.", "error");
    }
  },

  async delete_all_local_data() {
    try {
      const tx = Database.get_transaction(this.db,
        ["kanji", "radicals", "curriculum", "user_kanji", "stroke_diagrams", "settings", "metadata"], "readwrite");

      tx.objectStore("kanji").clear();
      tx.objectStore("radicals").clear();
      tx.objectStore("curriculum").clear();
      tx.objectStore("user_kanji").clear();
      tx.objectStore("stroke_diagrams").clear();
      tx.objectStore("settings").clear();
      tx.objectStore("metadata").clear();

      await new Promise(resolve => tx.oncomplete = resolve);
      this.show_status("All local data has been cleared.", "success");
    } catch (err) {
      console.error(err);
      this.show_status("Reset failed.", "error");
    }
  },

  show_status(message, type = "info") {
    const status_element = document.getElementById("global-status");
    const message_element = document.getElementById("status-message");

    message_element.textContent = message;
    status_element.className = `status-bar ${type} show`;
  },

  hide_status() {
    const status_element = document.getElementById("global-status");
    status_element.classList.remove("show");
  },
};

Settings.init();
