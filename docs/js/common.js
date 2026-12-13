// 2つの図で共通に使う小さな道具
const tooltip = {
  el: document.getElementById("tooltip"),
  show(html, event) {
    this.el.innerHTML = html;
    this.el.style.display = "block";
    this.move(event);
  },
  move(event) {
    const pad = 14;
    const { innerWidth, innerHeight } = window;
    const rect = this.el.getBoundingClientRect();
    const x = Math.min(event.clientX + pad, innerWidth - rect.width - pad);
    const y = Math.min(event.clientY + pad, innerHeight - rect.height - pad);
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
  },
  hide() {
    this.el.style.display = "none";
  },
};

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function percent(value) {
  return `${Math.round(value * 100)}%`;
}
