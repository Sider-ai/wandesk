import { addTranslations, t } from "./i18n.js";
import { escape } from "./model.js";

addTranslations({
  Account: "Compte",
  "Account menu": "Menu du compte",
  "Loading your account…": "Chargement de votre compte…",
});

export function createAccountUI({
  wandesk = () => window.wandesk,
  icon,
  refresh = () => {},
  // The Apps panel shares the corner and follows the account.
  onMenuOpen = () => {},
  onChange = () => {},
}) {
  let user = null,
    picture = null,
    loading = null,
    openMenu = null;
  const name = () => user?.username || "";
  // A stable color per account, so the same person's avatar looks the same
  // on every visit and in every header.
  const hue = (text) => {
    let h = 0;
    for (const ch of text) h = (h * 31 + ch.codePointAt(0)) % 360;
    return h;
  };
  const initial = (text) => [...text.trim()][0]?.toLocaleUpperCase() || "";
  // WanDesk answers with the picture's own data, which is drawn only when it
  // is an image, so a profile could not slip a script in.
  const validPicture = (value) =>
    typeof value === "string" &&
    /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(value)
      ? value
      : null;
  function avatar(extra = "") {
    const label = name();
    if (picture)
      return `<img class="avatar avatar-picture${extra}" src="${picture}" alt="" draggable="false">`;
    return label
      ? `<span class="avatar avatar-initial${extra}" style="--avatar-hue:${hue(label)}" aria-hidden="true">${escape(initial(label))}</span>`
      : `<span class="avatar${extra}" aria-hidden="true">${icon("user-round")}</span>`;
  }
  function markup() {
    const label = name();
    return `<button type="button" class="account-button" data-account-action="menu" aria-expanded="false" aria-label="${escape(label ? `${t("Account menu")} · ${label}` : t("Account menu"))}" title="${escape(label || t("Account"))}"${loading ? ' aria-busy="true"' : ""}>${avatar()}</button>`;
  }
  function menuMarkup() {
    const label = name();
    const detail = user?.email && user.email !== label ? user.email : "";
    const heading = label
      ? `<strong data-user-content>${escape(label)}</strong>`
      : `<strong>${loading ? "Loading your account…" : "Wandesk"}</strong>`;
    const line = detail
      ? `<small data-user-content>${escape(detail)}</small>`
      : label
        ? `<small>Wandesk</small>`
        : "";
    return `<div class="account-menu" role="group" aria-label="Account" aria-describedby="account-identity"><div class="account-identity" id="account-identity" role="none">${avatar(" avatar-large")}<div role="none">${heading}${line}</div></div></div>`;
  }
  function close(focusButton = false) {
    if (!openMenu) return;
    const { menu, button, dispose } = openMenu;
    openMenu = null;
    dispose();
    menu.remove();
    button.setAttribute("aria-expanded", "false");
    if (focusButton && button.isConnected) button.focus();
  }
  function open(button) {
    close();
    onMenuOpen();
    const host = button.closest("[data-account]");
    host.insertAdjacentHTML("beforeend", menuMarkup());
    const menu = host.querySelector(".account-menu");
    const outside = (e) => {
      if (!host.contains(e.target)) close();
    };
    const away = () => {
      // Focus that leaves the control, as to the canvas, takes the menu away.
      setTimeout(() => {
        if (openMenu?.menu === menu && !host.contains(document.activeElement))
          close();
      });
    };
    document.addEventListener("pointerdown", outside, true);
    host.addEventListener("focusout", away);
    openMenu = {
      menu,
      button,
      dispose() {
        document.removeEventListener("pointerdown", outside, true);
        host.removeEventListener("focusout", away);
      },
    };
    button.setAttribute("aria-expanded", "true");
    refresh(menu);
  }
  // Draws the account as last read into every header that shows it.
  function bind(root = document) {
    // A menu open while the account's picture arrives stays open.
    const reopen =
      openMenu && root.contains(openMenu.button)
        ? openMenu.button.closest("[data-account]")
        : null;
    close();
    for (const host of root.querySelectorAll("[data-account]")) {
      const focused = host.contains(document.activeElement);
      host.innerHTML = markup();
      const control = host.firstElementChild;
      if (focused) control.focus({ preventScroll: true });
      control.onclick = () => {
        if (openMenu?.button === control) return close(true);
        open(control);
      };
      control.onkeydown = (e) => {
        if (e.key === "Escape" && openMenu?.button === control) close(true);
      };
    }
    if (reopen?.isConnected) open(reopen.firstElementChild);
    refresh(root);
    onChange();
  }
  return {
    // The container both headers include; its content follows the account.
    markup: () => `<div class="account" data-account>${markup()}</div>`,
    bind,
    close,
    async refresh() {
      user = null;
      picture = null;
      loading = null;
      const p = wandesk();
      if (!p?.auth?.getUser) return bind();
      const attempt = (loading = Promise.all([
        Promise.resolve().then(() => p.auth.getUser()),
        // The picture is optional: without one, the avatar shows the
        // account's initial.
        Promise.resolve()
          .then(() => p.auth.getProfilePicture?.())
          .catch(() => null),
      ])
        .then(([result, image]) => {
          if (attempt !== loading) return;
          user = result || null;
          picture = validPicture(image);
        })
        .catch(() => {}));
      bind();
      await attempt;
      if (attempt !== loading) return;
      loading = null;
      bind();
    },
    user: () => user,
    name,
  };
}
