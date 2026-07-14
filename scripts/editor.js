/** Functionality for editor.html. */
import { Database } from "./database.js";

const Editor = {
  db: null,
  kanji_data: {},

  async init() {
    this.db = await Database.init();

    // Fetch all kanji data from our database.
    const kanji_list = await this.get_all_kanji();

    // Build the UI.
    let html = "";
    kanji_list.forEach(kanji => {
      const inner_html = `
      <tr data-literal="${kanji.literal}">
        <td class="kanji-literal">${kanji.literal}</td>
        <td><input type="text" class="onyomi"   value="" data-literal="${kanji.literal}" placeholder="onyomi"></td>
        <td><input type="text" class="kunyomi"  value="" data-literal="${kanji.literal}" placeholder="kunyomi"></td>
        <td><input type="text" class="examples" value="" data-literal="${kanji.literal}" placeholder="examples"></td>
      </tr>
      `;
      html += inner_html;
    });

    document.getElementById("kanji-list").innerHTML = html;

    document.getElementById("btn-export").addEventListener("click", () => this.export_data());
    document.getElementById("btn-import").addEventListener("click", () => this.import_data());
  },

  async get_all_kanji() {
    return new Promise((resolve) => {
      const tx = Database.get_transaction(this.db, ["kanji"]);
      const req = tx.objectStore("kanji").getAll();
      req.onsuccess = () => resolve(req.result);
    });
  },

  export_data() {
    const rows = document.querySelectorAll("#kanji-list tr");
    const exported_data = {};
    let num_rows_with_user_data = 0;

    // Build data to export.
    rows.forEach(row => {
      const literal = row.dataset.literal;
      const onyomi = row.querySelector(".onyomi").value.trim();
      const kunyomi = row.querySelector(".kunyomi").value.trim();
      const examples = row.querySelector(".examples").value.trim();

      exported_data[literal] = { onyomi, kunyomi, examples };

      if (onyomi || kunyomi || examples) {
        num_rows_with_user_data += 1;
      }
    });

    // Update progress.
    const total_kanji = rows.length;
    const percent_complete = Math.round((num_rows_with_user_data / total_kanji) * 100);
    document.getElementById("progress").innerHTML =
      `Completion: ${num_rows_with_user_data} / ${total_kanji} (${percent_complete}%)`;

    // Export data.
    const blob = new Blob([JSON.stringify(exported_data, null, 2)], { type: "application/json" });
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

          const rows = document.querySelectorAll("#kanji-list tr");
          rows.forEach(row => {
            const literal = row.dataset.literal;
            const match = imported[literal];

            if (match) {
              row.querySelector(".onyomi").value = match.onyomi || "";
              row.querySelector(".kunyomi").value = match.kunyomi || "";
              row.querySelector(".examples").value = match.examples || "";
            } else {
              console.error(`missing row for ${literal}`);
            }
          });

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
