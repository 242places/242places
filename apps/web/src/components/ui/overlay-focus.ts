export function focusOverlayHeading(event: Event) {
  const panel = event.target;
  if (!(panel instanceof HTMLElement)) return;
  const heading = panel.querySelector<HTMLElement>("[data-overlay-heading], h1, h2");
  if (!heading) return;
  event.preventDefault();
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}
