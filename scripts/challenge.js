/** This code pairs with the content in challenge.html. */

import { Database  } from "./database.js";
import { Constants } from "./constants.js";

const Challenge = {
  db: null,
  init () {
    this.attach_event_listeners();
  },

  attach_event_listeners() {
    const content_select = document.getElementById("challenge-content");
    content_select.addEventListener("change", () => {this.toggle_grade_selection()});

    document.getElementById("btn-start-kanji-challenge").addEventListener("click", () => this.start_challenge());
  },
  toggle_grade_selection() {
    const grade_selection = document.getElementById("grade-selection");
    const is_specific = document.getElementById("challenge-content").value === "specific-grades";
    grade_selection.style.display = is_specific ? "block" : "none";
  },

  async start_challenge() {
    const content = document.getElementById("challenge-content").value;
    const component = document.getElementById("challenge-component").value;
    const max_incorrect = document.getElementById("max-incorrect").value;

    let grades = [];
    if (content === "specific-grades") {
      grades = Array.from(document.querySelectorAll("#grade-selection input:checked"))
                    .map(cb => cb.value);
    }

    const params = new URLSearchParams({
      content: content,
      component: component,
      max_incorrect: max_incorrect
    });

    if (grades.length) {
      params.append("grades", grades.join(","));
    }

    window.location.href = `review.html?mode=${Constants.ReviewModeUrlParam.CHALLENGE}&${params.toString()}`;
  },
};

Challenge.init();
