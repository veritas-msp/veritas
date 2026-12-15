/**
 * Textes du bloc « Par provenance » des règles d'alerte (Administration et fenêtre du
 * centre de supervision). Les noms des outils (Checkmk, Bitdefender…) restent ceux des marques.
 */
const COPY = {
  fr: {
    title: "Par provenance",
    hint: "Réglez les alertes selon l'outil qui les lève. Un outil coupé ne crée plus d'alerte et ses alertes ouvertes se ferment à l'enregistrement ; « Critiques seulement » écarte ses warnings ; sans popup ni son, ses alertes entrent dans la file sans prévenir. Les échéances de Veritas ont leur propre bloc.",
    columns: {
      tool: "Outil",
      enabled: "Alertes",
      level: "Niveau",
      notify: "Popup et son",
    },
    columnHints: {
      enabled: "Coupé : l'outil ne crée plus aucune alerte",
      level: "Critiques seulement : ses warnings ne créent plus d'alerte",
      notify: "Coupé : ses nouvelles alertes arrivent dans la file sans popup ni son",
    },
    levels: {
      warning: "Tout (warnings et critiques)",
      critical: "Critiques seulement",
    },
    tools: {
      virt: "Virtualisation (Hyper-V, AWS, Azure)",
      rmm: "Agent RMM Veritas",
    },
    off: "Coupé",
  },
  en: {
    title: "By source",
    hint: "Set alerts according to the tool that raises them. A tool turned off no longer creates alerts and its open alerts close when you save; “Critical only” leaves out its warnings; without popup or sound, its alerts enter the queue quietly. Veritas deadlines have their own block.",
    columns: {
      tool: "Tool",
      enabled: "Alerts",
      level: "Level",
      notify: "Popup and sound",
    },
    columnHints: {
      enabled: "Off: the tool no longer creates any alert",
      level: "Critical only: its warnings no longer create alerts",
      notify: "Off: its new alerts enter the queue without popup or sound",
    },
    levels: {
      warning: "All (warnings and critical)",
      critical: "Critical only",
    },
    tools: {
      virt: "Virtualisation (Hyper-V, AWS, Azure)",
      rmm: "Veritas RMM agent",
    },
    off: "Off",
  },
  de: {
    title: "Nach Quelle",
    hint: "Alarme nach dem Tool einstellen, das sie auslöst. Ein ausgeschaltetes Tool erzeugt keine Alarme mehr, seine offenen Alarme werden beim Speichern geschlossen; „Nur kritische“ lässt seine Warnungen weg; ohne Popup und Ton landen seine Alarme still in der Warteschlange. Die Veritas-Fristen haben einen eigenen Block.",
    columns: {
      tool: "Tool",
      enabled: "Alarme",
      level: "Stufe",
      notify: "Popup und Ton",
    },
    columnHints: {
      enabled: "Aus: Das Tool erzeugt keine Alarme mehr",
      level: "Nur kritische: Seine Warnungen erzeugen keine Alarme mehr",
      notify: "Aus: Neue Alarme landen ohne Popup und Ton in der Warteschlange",
    },
    levels: {
      warning: "Alle (Warnungen und kritische)",
      critical: "Nur kritische",
    },
    tools: {
      virt: "Virtualisierung (Hyper-V, AWS, Azure)",
      rmm: "Veritas-RMM-Agent",
    },
    off: "Aus",
  },
  it: {
    title: "Per origine",
    hint: "Regola gli allarmi in base allo strumento che li genera. Uno strumento disattivato non crea più allarmi e quelli aperti si chiudono al salvataggio; « Solo critici » esclude i suoi warning; senza popup né suono, i suoi allarmi entrano nella coda senza avvisare. Le scadenze di Veritas hanno un blocco a parte.",
    columns: {
      tool: "Strumento",
      enabled: "Allarmi",
      level: "Livello",
      notify: "Popup e suono",
    },
    columnHints: {
      enabled: "Disattivato: lo strumento non crea più allarmi",
      level: "Solo critici: i suoi warning non creano più allarmi",
      notify: "Disattivato: i nuovi allarmi entrano nella coda senza popup né suono",
    },
    levels: {
      warning: "Tutto (warning e critici)",
      critical: "Solo critici",
    },
    tools: {
      virt: "Virtualizzazione (Hyper-V, AWS, Azure)",
      rmm: "Agente RMM Veritas",
    },
    off: "Disattivato",
  },
  es: {
    title: "Por origen",
    hint: "Ajuste las alertas según la herramienta que las genera. Una herramienta desactivada ya no crea alertas y sus alertas abiertas se cierran al guardar; « Solo críticas » descarta sus warnings; sin popup ni sonido, sus alertas entran en la cola sin avisar. Los vencimientos de Veritas tienen su propio bloque.",
    columns: {
      tool: "Herramienta",
      enabled: "Alertas",
      level: "Nivel",
      notify: "Popup y sonido",
    },
    columnHints: {
      enabled: "Desactivada: la herramienta ya no crea ninguna alerta",
      level: "Solo críticas: sus warnings ya no crean alertas",
      notify: "Desactivado: sus nuevas alertas entran en la cola sin popup ni sonido",
    },
    levels: {
      warning: "Todo (warnings y críticas)",
      critical: "Solo críticas",
    },
    tools: {
      virt: "Virtualización (Hyper-V, AWS, Azure)",
      rmm: "Agente RMM de Veritas",
    },
    off: "Desactivada",
  },
};

export function getSupervisionAlertSourceRulesCopy(locale) {
  const key = String(locale || "").slice(0, 2);
  return COPY[key] || COPY.en;
}
