import { escape } from "../model.js";
import { fold, searchTerms } from "../search-fold.js";
import { addTranslations, plural, t, language } from "../i18n.js";

// Role-based guides available offline in English and French. Each entry is
// [English, French]; the interface language chooses which one is shown.
export const GUIDES = [
  {
    role: "start",
    title: ["Create your first board", "Créer votre premier tableau"],
    body: [
      "Choose New board or a template from the library. Add sticky notes (N), text (T), shapes (S), arrows (A), and frames (F) from the toolbar, or drop images and files onto the board. Everything saves automatically; the status next to the board name shows when changes are saved.",
      "Choisissez Nouveau tableau ou un modèle de la bibliothèque. Ajoutez des notes adhésives (N), du texte (T), des formes (S), des flèches (A) et des cadres (F) à partir de la barre d’outils, ou déposez des images et des fichiers sur le tableau. Tout est enregistré automatiquement; l’état à côté du nom du tableau indique quand les modifications sont enregistrées.",
    ],
  },
  {
    role: "start",
    title: ["Move around large boards", "Se déplacer dans un grand tableau"],
    body: [
      "Pan with Space and drag, the Pan tool (H), or two fingers. Zoom with Ctrl/Cmd and the wheel, pinch, or the zoom controls. Frames and navigation works like a table of contents, the minimap (M) shows the whole board, and Find on board (Ctrl/Cmd F) searches text, tables, links, and files.",
      "Déplacez la vue avec Espace et un glisser, l’outil Déplacer la vue (H) ou deux doigts. Zoomez avec Ctrl/Cmd et la molette, un pincement ou les commandes de zoom. Cadres et navigation fonctionne comme une table des matières, la mini-carte (M) montre tout le tableau et Rechercher dans le tableau (Ctrl/Cmd F) cherche dans le texte, les tableaux de données, les liens et les fichiers.",
    ],
  },
  {
    role: "start",
    title: ["Use the keyboard", "Utiliser le clavier"],
    body: [
      "Every tool has a shortcut, and Ctrl/Cmd K opens the command palette. Board objects lists every object so you can select and edit without a mouse. Tab moves between controls; Enter edits the selected object; arrow keys nudge it; Escape cancels.",
      "Chaque outil a un raccourci, et Ctrl/Cmd K ouvre la palette de commandes. Objets du tableau énumère chaque objet pour le sélectionner et le modifier sans souris. Tab passe d’une commande à l’autre; Entrée modifie l’objet sélectionné; les flèches le déplacent; Échap annule.",
    ],
  },
  {
    role: "participant",
    title: [
      "Work offline or on a weak connection",
      "Travailler hors ligne ou avec une connexion faible",
    ],
    body: [
      "Your changes are kept on this device first and sent when the connection returns. The status beside the board name tells you when changes are waiting, live, or saved. Do not clear browser storage while changes are waiting.",
      "Vos modifications sont d’abord conservées sur cet appareil et envoyées au retour de la connexion. L’état à côté du nom du tableau indique si des modifications sont en attente, en direct ou enregistrées. Ne videz pas le stockage du navigateur pendant que des modifications sont en attente.",
    ],
  },
  {
    role: "participant",
    title: ["Recover earlier work", "Récupérer un travail antérieur"],
    body: [
      "Open More tools, then Version history. Restore a whole version, open it as a copy, restore selected objects or one frame, or recover objects deleted since. Restoring saves a new version, so nothing is lost.",
      "Ouvrez Autres outils, puis Historique des versions. Restaurez une version entière, ouvrez-en une copie, restaurez les objets sélectionnés ou un cadre, ou récupérez les objets supprimés depuis. La restauration enregistre une nouvelle version; rien n’est perdu.",
    ],
  },
  {
    role: "facilitator",
    title: ["Prepare a workshop", "Préparer un atelier"],
    body: [
      "Start from a facilitation playbook or template. Each step is a frame in order, so Frames and navigation and presentation mode walk through the agenda. Lock the frames and instructions you do not want moved, and add a timer.",
      "Commencez à partir d’un guide ou d’un modèle d’animation. Chaque étape est un cadre ordonné; Cadres et navigation et le mode présentation suivent donc l’ordre du jour. Verrouillez les cadres et les consignes à ne pas déplacer, et ajoutez un minuteur.",
    ],
  },
  {
    role: "facilitator",
    title: ["Capture and share results", "Consigner et partager les résultats"],
    body: [
      "Group sticky notes by color, tag, or AI themes. Export frames as PDF, PowerPoint slides, images, SVG, or spreadsheets. PDF exports of large boards split across pages with an overview of the page grid.",
      "Regroupez les notes adhésives par couleur, étiquette ou thème proposé par l’IA. Exportez des cadres en PDF, en diapositives PowerPoint, en images, en SVG ou en feuilles de calcul. Les exportations PDF des grands tableaux se répartissent sur plusieurs pages, avec une vue d’ensemble de la grille de pages.",
    ],
  },
  {
    role: "facilitator",
    title: [
      "Run a dot vote or a poll",
      "Mener un vote par points ou un sondage",
    ],
    body: [
      "Open Facilitation, then Voting. Choose the votable objects (all sticky notes, the selection, or the objects in chosen frames), votes per person, and a time limit, and whether votes are anonymous or results stay hidden until you reveal them, then choose Start voting. Participants select Vote on highlighted objects or use the list. For a question with set answers, use Poll. End voting to see the results, select the top results, or export them as CSV or JSON.",
      "Ouvrez Animation, puis Votes. Choisissez les objets soumis au vote (toutes les notes adhésives, la sélection ou les objets des cadres choisis), le nombre de votes par personne et la durée, et si les votes sont anonymes ou si les résultats restent masqués jusqu’à ce que vous les dévoiliez, puis choisissez Commencer le vote. Les participants choisissent Voter sur les objets mis en évidence ou utilisent la liste. Pour une question à choix prédéfinis, utilisez Sondage. Terminez le vote pour voir les résultats, sélectionner les meilleurs résultats ou les exporter en CSV ou en JSON.",
    ],
  },
  {
    role: "facilitator",
    title: [
      "Follow an agenda and review the workshop",
      "Suivre l’ordre du jour et faire le bilan de l’atelier",
    ],
    body: [
      "In Facilitation, Agenda, each frame becomes a step, in frame order; Edit agenda steps sets each step's duration and instructions. Start agenda, then move with Next step and Previous step. Start workshop session in Session to record attendance and contributions; Summary then shows participation, activity over time, and the most reacted and voted objects, and Export summary as CSV saves them.",
      "Dans Animation, Ordre du jour, chaque cadre devient une étape, dans l’ordre des cadres; Modifier les étapes de l’ordre du jour règle la durée et les consignes de chaque étape. Choisissez Commencer l’ordre du jour, puis passez d’une étape à l’autre avec Étape suivante et Étape précédente. Commencez la séance d’atelier dans Séance pour enregistrer les présences et les contributions; Bilan montre ensuite la participation, l’activité au fil du temps et les objets ayant suscité le plus de réactions et de votes, et Exporter le bilan en CSV les enregistre.",
    ],
  },
  {
    role: "start",
    title: ["Migrate from Miro", "Migrer depuis Miro"],
    body: [
      "On the Boards tab, choose Migrate from Miro. Load your Miro boards with an access token, review a dry run, and migrate in phases. Owners and member roles carry over by email, a report lists every board's result, and a phase can be rolled back.",
      "Dans l’onglet Tableaux, choisissez Migrer depuis Miro. Chargez vos tableaux Miro avec un jeton d’accès, examinez un essai et migrez par étapes. Les propriétaires et les rôles des membres sont conservés par courriel, un rapport indique le résultat de chaque tableau et une étape peut être annulée.",
    ],
  },
  {
    role: "start",
    title: ["Accessibility features", "Fonctions d’accessibilité"],
    body: [
      "The interface works with a keyboard and screen readers, supports light, dark, and high-contrast system themes, respects reduced motion, and is available in English and French. Board objects gives a text list of the canvas, Find on board reads object text, and frames give large boards a navigable structure.",
      "L’interface fonctionne avec un clavier et des lecteurs d’écran, prend en charge les thèmes clair, sombre et à contraste élevé du système, respecte la réduction des animations et est offerte en français et en anglais. Objets du tableau donne une liste textuelle du canevas, Rechercher dans le tableau lit le texte des objets et les cadres donnent une structure navigable aux grands tableaux.",
    ],
  },
];
const ROLES = [
  ["all", "All guides"],
  ["start", "Getting started"],
  ["participant", "Participants"],
  ["facilitator", "Facilitators"],
];
// Guides are found by the language they are shown in, so every guide found
// shows what was typed: "table" does not bring up guides that only say
// "tableau" in French. Case, accents, and the kind of apostrophe typed do
// not matter.
export function searchGuides(query = "", role = "all", lang = language) {
  const l = lang === "fr" ? 1 : 0;
  const words = searchTerms(query);
  return GUIDES.filter((g) => role === "all" || g.role === role)
    .filter((g) => {
      const hay = fold(`${g.title[l]} ${g.body[l]}`);
      return words.every((w) => hay.includes(w));
    })
    .map((g) => ({ role: g.role, title: g.title[l], body: g.body[l] }));
}
export function createHelpCenter({
  modal,
  icon,
  tour,
  shortcuts,
  refresh = () => {},
  toast = () => {},
  feedback = null,
}) {
  return {
    open(role = "all") {
      modal(
        "Help and training",
        `<div class="help-top"><label class="search">${icon("search")}<input id="help-search" type="search" aria-label="${t("Search help")}" placeholder="${t("Search help")}"></label><label class="field">${t("Guides for")}<select id="help-role">${ROLES.map(([v, l]) => `<option value="${v}" ${v === role ? "selected" : ""}>${t(l)}</option>`).join("")}</select></label></div><div class="dialog-footer help-actions"><button class="secondary" id="help-tour">${icon("map")}${t("Take the tour")}</button><button class="secondary" id="help-keys">${icon("keyboard")}${t("Keyboard shortcuts")}</button>${feedback?.available() ? `<button class="secondary" id="help-app-feedback" title="${t("Tell the people who make Whiteboard what to improve")}">${icon("message-square-heart")}${t("Send feedback")}</button>` : ""}</div><p id="help-count" class="sr-only" role="status"></p><div id="help-results" class="help-results"></div>`,
        (d) => {
          d.classList.add("help-dialog");
          const render = () => {
            const results = searchGuides(
              d.querySelector("#help-search").value,
              d.querySelector("#help-role").value,
            );
            d.querySelector("#help-results").innerHTML = results.length
              ? results
                  .map(
                    (g) =>
                      `<details class="help-guide"><summary>${escape(g.title)}</summary><p data-user-content>${escape(g.body)}</p></details>`,
                  )
                  .join("")
              : `<p>${t("No guides match your search.")}</p>`;
            // The count is announced, not every guide in the list.
            d.querySelector("#help-count").textContent = results.length
              ? plural(results.length, "{count} guide", "{count} guides")
              : t("No guides match your search.");
            refresh();
          };
          d.querySelector("#help-search").oninput = render;
          d.querySelector("#help-role").onchange = render;
          d.querySelector("#help-tour").onclick = () => {
            d.close();
            tour();
          };
          d.querySelector("#help-keys").onclick = () => {
            d.close();
            shortcuts();
          };
          d.querySelector("#help-app-feedback")?.addEventListener(
            "click",
            () => {
              d.close();
              feedback.send();
            },
          );
          render();
        },
      );
    },
  };
}

addTranslations({
  "Help and training": "Aide et formation",
  "Rate your experience": "Évaluez votre expérience",
  "How easy is Whiteboard to use?": "Whiteboard est-il facile à utiliser?",
  "1 is very hard, 5 is very easy. Ratings are anonymous.":
    "1 signifie très difficile, 5 très facile. Les évaluations sont anonymes.",
  "What would make it better? (optional)":
    "Qu’est-ce qui l’améliorerait? (facultatif)",
  "Send feedback": "Envoyer la rétroaction",
  "Send rating": "Envoyer l’évaluation",
  "Tell the people who make Whiteboard what to improve":
    "Dites aux créateurs de Whiteboard ce qu’ils pourraient améliorer",
  "Invalid feedback language.": "Langue de rétroaction invalide.",
  "Thank you for your feedback.": "Merci de votre rétroaction.",
  "Search help": "Chercher dans l’aide",
  guide: "guide",
  guides: "guides",
  "Guides for": "Guides pour",
  "All guides": "Tous les guides",
  "Getting started": "Premiers pas",
  Participants: "Participants",
  Facilitators: "Animateurs",
  Administrators: "Administrateurs",
  "Take the tour": "Faire la visite",
  "Keyboard shortcuts": "Raccourcis clavier",
  "No guides match your search.":
    "Aucun guide ne correspond à votre recherche.",
});
