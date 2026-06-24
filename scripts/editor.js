/** Functionality for editor.html. */
import { Database } from "./database.js";

const Editor = {
  db: null,
  kanji_data: {},

  async init() {
    this.db = await Database.init();
    await this.load_all_kanji();
    this.render_editor();

    document.getElementById("btn-export").addEventListener("click", () => this.export_data());
    document.getElementById("btn-import").addEventListener("click", () => this.import_data());
  },

  async load_all_kanji() {
    const kanji_list = await this.get_all_kanji();
    kanji_list.forEach(kanji => {
      this.kanji_data[kanji.literal] = {
        onyomi: "",
        kunyomi: "",
        examples: "",
      };
    });
  },

  async get_all_kanji() {
    return new Promise((resolve) => {
      const tx = Database.get_transaction(this.db, ["kanji"]);
      const req = tx.objectStore("kanji").getAll();
      req.onsuccess = () => resolve(req.result);
    });
  },

  render_editor() {
    const container = document.getElementById("kanji-list");
    container.innerHTML = '';

    Object.keys(this.kanji_data).sort().forEach(literal => {
      const data = this.kanji_data[literal];

      const div = document.createElement("div");
      div.className = "kanji-edit-row";
      div.innerHTML = `
        <div class="kanji-literal">${literal}</div>
        <input type="text" class="onyomi" value="${data.onyomi}" placeholder="onyomi">
        <input type="text" class="kunyomi" value="${data.kunyomi}" placeholder="kunyomi">
        <input type="text" class="examples" value="${data.examples}" placeholder="examples">
      `;

      // Save on change
      div.querySelectorAll("input").forEach(input => {
        input.addEventListener("change", () => {
          this.kanji_data[literal][input.className] = input.value;
        });
      });

      container.appendChild(div);
    });
  },

  export_data() {
    const blob = new Blob([JSON.stringify(this.kanji_data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kanji-edits.json';
    link.click();
    URL.revokeObjectURL(url);
  },

  import_data() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = (e) => {
      const file = e.target.files[0];
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const imported = JSON.parse(event.target.result);
          Object.assign(this.kanji_data, imported);
          this.render_editor();
          console.log("imported successfully");
        } catch (err) {
          console.log("invalid JSON file");
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }
};

Editor.init();
