/** This script manages content on settings.html. */

import { Database  } from "./database.js";
import { Constants } from "./constants.js";

const Settings = {
  db: null,
  remote_token: null,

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
    document.getElementById("btn-export").addEventListener("click", () => this.export_user_state());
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

    this.show_status("Settings updated.", "save-status", "success");
  },

  async save_setting(key, value) {
    return new Promise((resolve) => {
      const tx = Database.get_transaction(this.db, ["settings"], "readwrite");
      tx.objectStore("settings").put({ key, value });
      tx.oncomplete = resolve;
    });
  },

  async push_to_remote() {
    this.remote_token = document.getElementById("remote-token").value.trim();
    if (!this.remote_token) {
      this.show_status("A token is requried to push to your repo.", "remote-sync-status", "error");
      return;
    }
    this.show_status("Pushing to a remote repo is not implemented.", "remote-sync-status", "info");
  },

  async pull_from_remote() {
    this.remote_token = document.getElementById("remote-token").value.trim();
    if (!this.remote_token) {
      this.show_status("A token is requried to pull from your repo.", "remote-sync-status", "error");
      return;
    }
    this.show_status("Pulling from a remote repo is not implemented.", "remote-sync-status", "info");
  },

  async export_user_state() {
    try {
      const user_kanji_list = await Database.get_all_user_kanji_states(this.db);
      const settings_data = await this.get_all_settings();
      const last_updated = await Database.get_user_state_last_update_time(this.db) ||
                           new Date().toISOString();

      const user_state = {
        last_updated: last_updated,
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

      this.show_status("user_state.json downloaded successfully.", "local-sync-status", "success");
    } catch (err) {
      console.error(`settings: failed to export user state: ${err}`);
      this.show_status("Failed to export user state.", "local-sync-status", "error");
    }
  },

  show_status(message, element_id, type = "info") {
    const status_element = document.getElementById(element_id);
    if (!status_element) { return; }

    status_element.textContent = message;
    status_element.className = `status-message status-${type}`;
  },
};

Settings.init();
