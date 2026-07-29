import * as Constants from "./constants.js";
import * as Database from "./database.js";
import * as Loader from "./loader.js";
import * as Types from "./types.js";
let db = null;
async function init() {
    console.log("index: initializing application");
    try {
        db = await Database.init();
        console.log("index: database object stores are ready");
        await Loader.loadStaticData();
        console.log("index: static data is loaded");
        renderProgressTable();
        updateReviewCount();
        console.log("index: application is fully initialized");
    }
    catch (err) {
        console.error("index: application initialization failed:", err);
        showError("Failed to initialize the app. Try refreshing the page.");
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
            throw new Error("Database is not initialized.");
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
            throw new Error("Couldn't get a handle on the time element.");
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
        console.error(`index: failed to determine time until next review: ${err}`);
    }
}
async function renderProgressTable() {
    if (!db) {
        console.error("index: Database is not yet initialized.");
        return;
    }
    const curriculum = await Database.getCurriculum(db);
    if (!curriculum) {
        console.error("index: can't populate progress table; missing curriculum");
        return;
    }
    const isNarrowDisplay = window.innerWidth < Constants.minWideWindowSizePx;
    let tbody = null;
    if (isNarrowDisplay) {
        const header = document.getElementById("progress-table-narrow-header");
        if (!header) {
            console.error("Couldn't get a handle to the progress table header element.");
            return;
        }
        header.innerHTML = "";
        const headerRow = document.createElement("tr");
        headerRow.innerHTML = `
        <tr>
          <th>Group</th>
          <th>${Constants.intervalDisplay[Constants.interval.NEW]}</th>
          <th>Scheduled</th>
          <th>Completion</th>
        </tr>
    `;
        header.appendChild(headerRow);
        tbody = document.getElementById("progress-table-narrow-body");
    }
    else {
        const header = document.getElementById("progress-table-wide-header");
        if (!header) {
            console.error("Couldn't get a handle to the progress table header element.");
            return;
        }
        header.innerHTML = "";
        const headerRow = document.createElement("tr");
        headerRow.innerHTML = `
        <tr>
          <th>Group</th>
          <th>${Constants.intervalDisplay[Constants.interval.NEW]}</th>
          <th>${Constants.intervalDisplay[Constants.interval.HOURS_6]}</th>
          <th>${Constants.intervalDisplay[Constants.interval.HOURS_12]}</th>
          <th>${Constants.intervalDisplay[Constants.interval.DAYS_1]}</th>
          <th>${Constants.intervalDisplay[Constants.interval.DAYS_2]}</th>
          <th>${Constants.intervalDisplay[Constants.interval.DAYS_4]}</th>
          <th>${Constants.intervalDisplay[Constants.interval.DAYS_8]}</th>
          <th>${Constants.intervalDisplay[Constants.interval.DAYS_16]}</th>
          <th>${Constants.intervalDisplay[Constants.interval.MONTHS_1]}</th>
          <th>${Constants.intervalDisplay[Constants.interval.MONTHS_2]}</th>
          <th>Completion</th>
        </tr>
    `;
        header.appendChild(headerRow);
        tbody = document.getElementById("progress-table-wide-body");
    }
    if (!tbody) {
        console.error("Couldn't get a handle on the table body.");
        return;
    }
    tbody.innerHTML = "";
    const userKanjiList = await Database.getAllUserKanjiStates(db);
    const userMap = new Map(userKanjiList.map(u => [u.literal, u]));
    const groupKeys = Object.keys(curriculum).filter(k => k.startsWith("group_"));
    groupKeys.forEach(groupKey => {
        const kanjiList = curriculum[groupKey];
        const total = kanjiList.length;
        const intervalBucket = new Array(Constants.interval.SUSPENDED + 1).fill(0);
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
            // interval. "new" is weighted by 0.0, meaning no completion credit is
            // given. "completed" and "suspended" are weighted by 1.0, meaning full
            // credit.
            const state = userMap.get(literal);
            if (!state) {
                intervalBucket[Constants.interval.NEW]++;
            }
            else if (state.intervalId <= Constants.interval.SUSPENDED) {
                intervalBucket[state.intervalId]++;
                if (state.intervalId === Constants.interval.COMPLETE ||
                    state.intervalId === Constants.interval.SUSPENDED) {
                    percentComplete += (1.0 / total) * 100;
                }
                else {
                    percentComplete += (1.0 / total) * (state.intervalId / effectiveNumIntervals) * 100;
                }
            }
            else {
                console.error(`index: invalid interval ID ${state.intervalId} in state for kanji ${literal}`);
            }
        });
        const row = document.createElement("tr");
        if (isNarrowDisplay) {
            const learningCount = total -
                intervalBucket[Constants.interval.NEW] -
                intervalBucket[Constants.interval.COMPLETE] -
                intervalBucket[Constants.interval.SUSPENDED];
            row.innerHTML = `
        <td><strong>${Constants.groupDisplay[groupKey]}</strong></td>
        <td>${intervalBucket[Constants.interval.NEW]}</td>
        <td>${learningCount}</td>
        <td>${Math.trunc(percentComplete)}%</td>
      `;
        }
        else {
            row.innerHTML = `
        <td><strong>${Constants.groupDisplay[groupKey]}</strong></td>
        <td>${intervalBucket[Constants.interval.NEW]}</td>
        <td>${intervalBucket[Constants.interval.HOURS_6]}</td>
        <td>${intervalBucket[Constants.interval.HOURS_12]}</td>
        <td>${intervalBucket[Constants.interval.DAYS_1]}</td>
        <td>${intervalBucket[Constants.interval.DAYS_2]}</td>
        <td>${intervalBucket[Constants.interval.DAYS_4]}</td>
        <td>${intervalBucket[Constants.interval.DAYS_8]}</td>
        <td>${intervalBucket[Constants.interval.DAYS_16]}</td>
        <td>${intervalBucket[Constants.interval.MONTHS_1]}</td>
        <td>${intervalBucket[Constants.interval.MONTHS_2]}</td>
        <td>${Math.trunc(percentComplete)}%</td>
      `;
        }
        tbody.appendChild(row);
    });
}
async function updateReviewCount() {
    try {
        if (!db) {
            throw new Error("Database is not initialized yet.");
        }
        const count = await Database.getNumItemsReviewable(db);
        const reviewButton = document.getElementById("review-btn");
        if (reviewButton) {
            reviewButton.textContent += ` (${count})`;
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
            throw new Error("Review button was not found.");
        }
    }
    catch (err) {
        console.error(`index: failed to fetch number of items available for review: ${err}`);
    }
}
function showError(msg) {
    const errorDiv = document.createElement("div");
    errorDiv.style.cssText = "background:#fee; color:#c00; padding:1rem; margin:1rem; border-radius:6px;";
    errorDiv.textContent = msg;
    const content_element = document.querySelector(".content");
    if (!content_element) {
        console.error("When showing a message, could not get a handle on the content element.");
        return;
    }
    content_element.prepend(errorDiv);
}
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => init());
}
else {
    init();
}
//# sourceMappingURL=index.js.map