import * as Constants from "./constants.js";
import * as Database from "./database.js";
import * as Loader from "./loader.js";
import * as StatusBar from "./statusBar.js";
import * as Types from "./types.js";
let db = null;
async function init() {
    try {
        db = await Database.init();
        const ok = await Loader.loadStaticData();
        if (!ok) {
            StatusBar.show("Failed to load static data. Check the web console.", "error");
            return;
        }
        renderProgressTable();
        updateReviewCount();
        console.log("Application is fully initialized.");
    }
    catch (err) {
        StatusBar.show(`Application initialization failed: ${err}`, "error");
        return;
    }
    addEventListeners();
    renderNextAvailableReviewTime();
}
function addEventListeners() {
    // If we don't re-render the table on page resize, the CSS media property
    // will change the display style of the wide and narrow tables, but we won't
    // build one or the other. So we react to window resize and re-render
    // on demand. We debounce rendering so that we don't react too aggressively.
    let resizeTimeout = 0;
    // At least Safari on mobile will trigger a resize event on scroll because
    // the browser dynamically adds toolbars (address bar, bottom navigation).
    // This causes the app to snap the view position back to the top of the page
    // after we re-render the progress table. So, we filter resize events based
    // on whether the page width actually changed.
    let currentWidth = window.innerWidth;
    window.addEventListener("resize", () => {
        if (window.innerWidth === currentWidth) {
            return;
        }
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
            renderProgressTable();
            currentWidth = window.innerWidth;
        }, 150);
    });
}
async function renderNextAvailableReviewTime() {
    try {
        if (!db) {
            StatusBar.show("Database is not initialized. Check the web console for more info.", "error");
            return;
        }
        const userKanji = await Database.getAllUserKanjiStates(db);
        const now = new Date();
        let earliest = null;
        for (const item of userKanji) {
            if (item.availableAt &&
                item.intervalId > Constants.interval.NEW &&
                item.intervalId < Constants.interval.COMPLETE) {
                const available = new Date(item.availableAt);
                if (!earliest || available < earliest) {
                    earliest = available;
                }
            }
        }
        const timeElement = document.getElementById("next-review-time");
        if (!timeElement) {
            StatusBar.show("Can't show next review time: couldn't get a handle on the time element.", "error");
            return;
        }
        if (!earliest) {
            // No reviews scheduled.
            timeElement.style.display = "none";
            return;
        }
        const diffMs = earliest.getTime() - now.getTime();
        if (diffMs <= 0) {
            // Reviews are available now. This is indicated by the review button
            // being enabled and the review count being shown in the button.
            timeElement.style.display = "none";
            return;
        }
        const diffHours = Math.ceil(diffMs / (1000 * 60 * 60));
        const daysInMonth = 30;
        const hoursInDay = 24;
        const hoursInMonth = daysInMonth * hoursInDay;
        if (diffHours / hoursInMonth > 1) {
            const diffMonths = Math.ceil(diffHours / hoursInMonth);
            const unit = `month${diffMonths > 1 ? "s" : ""}`;
            timeElement.textContent = `Next review available in about ${diffMonths} ${unit}.`;
        }
        else if (diffHours / hoursInDay > 1) {
            const diffDays = Math.ceil(diffHours / hoursInDay);
            const unit = `day${diffDays > 1 ? "s" : ""}`;
            timeElement.textContent = `Next review available in about ${diffDays} ${unit}.`;
        }
        else {
            const unit = `hour${diffHours > 1 ? "s" : ""}`;
            timeElement.textContent = `Next review available in about ${diffHours} ${unit}.`;
        }
    }
    catch (err) {
        StatusBar.show(`Failed to determine time until next review: ${err}`, "error");
    }
}
async function renderProgressTable() {
    if (!db) {
        StatusBar.show("Can't render progress table: database is not yet initialized.", "error");
        return;
    }
    const curriculum = await Database.getCurriculum(db);
    if (!curriculum) {
        StatusBar.show("Can't populate the progress table; missing curriculum", "error");
        return;
    }
    const progressTable = document.getElementById("progress-table-wide");
    const progressTablePlaceholder = document.getElementById("progress-table-placeholder");
    const header = document.getElementById("progress-table-wide-header");
    if (!progressTable || !progressTablePlaceholder || !header) {
        StatusBar.show("Can't show user progress: couldn't get a handle to one or more progress table elements.", "error");
        return;
    }
    header.innerHTML = "";
    const headerRow = document.createElement("tr");
    headerRow.innerHTML = `
      <tr>
        <th>Group</th>
        <th>New / Underway</th>
        <th>Progress</th>
      </tr>
  `;
    header.appendChild(headerRow);
    const tbody = document.getElementById("progress-table-wide-body");
    if (!tbody) {
        StatusBar.show("Can't show user progress: couldn't get a handle on the table body.", "error");
        return;
    }
    tbody.innerHTML = "";
    const userKanjiList = await Database.getAllUserKanjiStates(db);
    const userMap = new Map(userKanjiList.map(u => [u.literal, u]));
    const groupKeys = Object.keys(curriculum).filter(k => k.startsWith("group_"));
    groupKeys.forEach(groupKey => {
        const kanjiList = curriculum[groupKey];
        const total = kanjiList.length;
        let newCount = 0;
        let underwayCount = 0;
        let percentComplete = 0.0;
        // Add 1 to count for both the complete and suspended interval. Since
        // the new interval has value `0`, it is conveniently not counted here.
        let effectiveNumIntervals = Constants.interval.MONTHS_2 + 1;
        kanjiList.forEach(literal => {
            // For a given group of kanji, percentage complete is computed as follows.
            // Each item (kanji) contributes to the completion percentage as it moves
            // through the review intervals. If there are 10 items in a group, each
            // item is maximally worth 10% of the completion percentage for that
            // group. Completion percentage per item is weighted by the item's current
            // interval. NEW is weighted by 0.0, meaning no completion credit is
            // given. COMPLETED and SUSPENDED are weighted by 1.0, meaning full
            // credit.
            const state = userMap.get(literal);
            if (state && state.intervalId <= Constants.interval.SUSPENDED) {
                if (state.intervalId === Constants.interval.COMPLETE ||
                    state.intervalId === Constants.interval.SUSPENDED) {
                    percentComplete += (1.0 / total) * 100;
                }
                else {
                    percentComplete += (1.0 / total) * (state.intervalId / effectiveNumIntervals) * 100;
                    underwayCount += 1;
                }
            }
            if (!state || state.intervalId === Constants.interval.NEW) {
                newCount += 1;
            }
        });
        const row = document.createElement("tr");
        percentComplete = Math.trunc(percentComplete);
        const progress = percentComplete == 100 ? "complete" : `<progress value="${percentComplete}" max="100" />`;
        row.innerHTML = `
      <td><strong>${Constants.groupDisplay[groupKey]}</strong></td>
      <td>${newCount} / ${underwayCount}</td>
      <td>${progress}</td>
    `;
        tbody.appendChild(row);
    });
    progressTablePlaceholder.classList.toggle("not-displayed", true);
    progressTable.classList.toggle("not-displayed", false);
}
async function updateReviewCount() {
    try {
        if (!db) {
            StatusBar.show("Can't update review count: database is not initialized yet.", "error");
            return;
        }
        const count = await Database.getNumItemsReviewable(db);
        const reviewButton = document.getElementById("review-btn");
        if (reviewButton) {
            reviewButton.textContent += `: ${count}`;
            if (count === 0) {
                reviewButton.classList.add("disabled");
                reviewButton.style.pointerEvents = "none";
                reviewButton.style.opacity = "0.6";
            }
            else {
                reviewButton.classList.remove("disabled");
                reviewButton.style.pointerEvents = "auto";
                reviewButton.style.opacity = "1";
            }
        }
        else {
            StatusBar.show("Can't display updated review count: review button was not found.", "error");
            return;
        }
    }
    catch (err) {
        StatusBar.show(`Failed to fetch number of items available for review: ${err}`, "error");
    }
}
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => init());
}
else {
    init();
}
//# sourceMappingURL=index.js.map