/* Manages a reusable sticky status banner for user-facing notifications. */

export type StatusType =
  | "info"
  | "error"
  | "success";

export interface StatusAction {
  label: string;
  onClick: () => void;
}

let containerElement: HTMLDivElement | null = null;
let textElement: HTMLSpanElement | null = null;

/**
 * Constructs the status bar DOM subtree and wires its dismiss button click
 * listener. Mutates module-level `containerElement` and `textElement` to
 * reference the newly created elements. Does not insert the element into the
 * document.
 *
 * @return {HTMLDivElement} The root status banner element, initially hidden.
 */
function createStatusBar(): HTMLDivElement {
  const container = document.createElement("div");
  container.id = "status-container";
  container.className = "status-banner not-displayed";
  container.setAttribute("role", "status");
  container.setAttribute("aria-live", "polite");

  const content = document.createElement("div");
  content.className = "container status-content";

  const text = document.createElement("span");
  text.id = "status-text";

  const closeLink = document.createElement("a");
  closeLink.href = "#close";
  closeLink.id = "status-close";
  closeLink.setAttribute("role", "button");
  closeLink.className = "contrast outline text-link";
  closeLink.setAttribute("aria-label", "Dismiss");
  closeLink.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
  closeLink.addEventListener("click", (event) => {
    event.preventDefault();
    hide();
  });

  content.append(text, closeLink);
  container.append(content);

  containerElement = container;
  textElement = text;
  return container;
}

/**
 * Creates and prepends the status bar into `prependTo`, or into `<main>`
 * (falling back to `document.body`) if omitted. Safe to call multiple times;
 * subsequent calls are no-ops.
 *
 * @param {HTMLElement} [prependTo] - Optional container element to prepend the
 * status bar to.
 */
export function init(prependTo?: HTMLElement): void {
  if (containerElement) {
    return;
  }

  const target = prependTo ?? document.querySelector("main") ?? document.body;
  const bar = createStatusBar();
  target.prepend(bar);
}

/**
 * Displays a status message in the banner, lazily initializing and mounting
 * the status bar if `init` has not been called yet.
 *
 * @param {string} message - The text message to display in the status banner.
 * @param {StatusType} [type="info"] - The visual style of the status message.
 * @param {StatusAction} [action] - Optional inline action link rendered after
 * `message` inside the status banner.
 */
export function show(message: string, type: StatusType = "info", action?: StatusAction): void {
  if (!containerElement || !textElement) {
    init();
  }
  if (!containerElement || !textElement) {
    console.error("statusBar: failed to initialize status bar elements.");
    return;
  }

  textElement.textContent = message;
  if (action) {
    const actionLinkElement = document.createElement("a");
    actionLinkElement.href = "#";
    actionLinkElement.textContent = action.label;
    actionLinkElement.addEventListener("click", (event) => {
      event.preventDefault();
      action.onClick();
    });
    textElement.append(" ", actionLinkElement);
  }

  containerElement.className = "status-banner";
  if (type !== "info") {
    containerElement.classList.add(type);
  }
}

/**
 * Displays a success message in the banner. Otherwise has the same interface
 * behavior as `show`.
 *
 * @param {string} message - The success message to display in the status banner.
 */
export function show_success(message: string): void {
  show(message, "success");
}

/**
 * Displays an error message in the banner. Otherwise has the same interface
 * behavior as `show`.
 *
 * @param {string} message - The error message to display in the status banner.
 */
export function show_error(message: string): void {
  show(message, "error");
}

/** Hides the status banner if it has been initialized. */
export function hide(): void {
  if (!containerElement) {
    return;
  }
  containerElement.classList.add("not-displayed");
}
