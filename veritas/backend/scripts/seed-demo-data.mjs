/**
 * Remplit la base LOCALE avec un jeu de données de démonstration cohérent et fictif :
 * entreprises (avec sites), contacts, prestataires, techniciens, matériel, services
 * (antivirus, antispam, noms de domaine, SSL, licences, sauvegardes), tickets support
 * (avec commentaires et historique) et événements de planning.
 *
 *   node scripts/seed-demo-data.mjs          # ajoute les données (refuse si déjà présentes)
 *   node scripts/seed-demo-data.mjs --reset  # supprime les données de démo puis les recrée
 *   node scripts/seed-demo-data.mjs --purge  # supprime seulement les données de démo
 *
 * Toutes les entreprises de démo ont un numéro client « DEMO-xx » ; les techniciens ont une
 * adresse @demo.veritas.test. C'est ce qui permet de les retrouver pour --reset/--purge.
 * Refuse de tourner si la base n'est pas locale.
 */
import crypto from "node:crypto";
import bcrypt from "bcrypt";
import { closeDBConnections, initDBConnection, pool } from "../database/db.js";
import { DEMO_EQUIPMENT } from "./seed-demo-equipment.mjs";

const NOW = new Date();
const FAMILY_TYPE = {
  servers: "Serveurs",
  save: "Sauvegarde",
  firewall: "Firewalls",
  internet: "Internet",
  wifi: "BorneWifi",
};
const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------
let seed = 42;
function rand() {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const daysAgo = (d, h = 9, m = 0) => {
  const t = new Date(NOW.getTime() - d * DAY);
  t.setHours(h, m, 0, 0);
  return t;
};
/** Date -> heure locale « murale » sans fuseau (format attendu par le planning). */
const pad = (v) => String(v).padStart(2, "0");
const utcNaive = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
/** Date à J+offset (négatif = passé), heure locale. Recule au vendredi si week-end. */
function workDay(offset, h, m = 0) {
  const t = new Date(NOW);
  t.setDate(t.getDate() + offset);
  while (t.getDay() === 0 || t.getDay() === 6) t.setDate(t.getDate() + (offset >= 0 ? 1 : -1));
  t.setHours(h, m, 0, 0);
  return t;
}
const slug = (s) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

// ---------------------------------------------------------------------------
// Référentiel fictif
// ---------------------------------------------------------------------------
const SLA = {
  enabled: true,
  byPriority: {
    low: { resolutionHours: 48, firstResponseHours: 8 },
    normal: { resolutionHours: 24, firstResponseHours: 4 },
    high: { resolutionHours: 8, firstResponseHours: 2 },
    urgent: { resolutionHours: 4, firstResponseHours: 1 },
  },
};

export const DEMO_CLIENTS = [
  {
    key: "boulangerie",
    name: "Boulangeries Morin & Fils",
    secteur: "Commerce / Distribution",
    domain: "morin-boulangerie.fr",
    address: "14 rue des Halles, 37000 Tours",
    siret: "81234567800014",
    icon: "mdi:baguette",
    color: "#b45309",
    contrat: "PROFESSIONNEL",
    options: {
      Support: true,
      Monitoring: true,
      Curatif: true,
      Preventif: false,
      Hebergement: false,
    },
    sites: [
      { name: "Siège - Tours centre", address: "14 rue des Halles, 37000 Tours" },
      { name: "Boutique Saint-Cyr", address: "3 place de la Mairie, 37540 Saint-Cyr-sur-Loire" },
      { name: "Laboratoire Joué", address: "ZA de la Liodière, 37300 Joué-lès-Tours" },
    ],
  },
  {
    key: "cabinet",
    name: "Cabinet Lefèvre Avocats",
    secteur: "Juridique / Notariat",
    domain: "lefevre-avocats.fr",
    address: "8 boulevard Haussmann, 75009 Paris",
    siret: "52345678900021",
    icon: "mdi:scale-balance",
    color: "#1d4ed8",
    contrat: "PREMIUM",
    options: { Support: true, Monitoring: true, Curatif: true, Preventif: true, Hebergement: true },
    sites: [{ name: "Cabinet Paris 9e", address: "8 boulevard Haussmann, 75009 Paris" }],
  },
  {
    key: "clinique",
    name: "Clinique Vétérinaire des Tilleuls",
    secteur: "Santé",
    domain: "veto-tilleuls.fr",
    address: "22 avenue des Tilleuls, 69006 Lyon",
    siret: "43456789000035",
    icon: "mdi:paw",
    color: "#047857",
    contrat: "PROFESSIONNEL",
    options: {
      Support: true,
      Monitoring: true,
      Curatif: false,
      Preventif: true,
      Hebergement: false,
    },
    sites: [
      { name: "Clinique Lyon 6e", address: "22 avenue des Tilleuls, 69006 Lyon" },
      { name: "Annexe Villeurbanne", address: "5 rue Racine, 69100 Villeurbanne" },
    ],
  },
  {
    key: "transports",
    name: "Transports Garnier Logistique",
    secteur: "Transport / Logistique",
    domain: "garnier-logistique.com",
    address: "Parc d'activités Nord, 59160 Lomme",
    siret: "39876543200047",
    icon: "mdi:truck-fast-outline",
    color: "#dc2626",
    contrat: "PREMIUM",
    options: {
      Support: true,
      Monitoring: true,
      Curatif: true,
      Preventif: true,
      Hebergement: false,
    },
    sites: [
      { name: "Plateforme Lomme", address: "Parc d'activités Nord, 59160 Lomme" },
      { name: "Entrepôt Arras", address: "12 rue de l'Industrie, 62000 Arras" },
    ],
  },
  {
    key: "archi",
    name: "Atelier Nuances Architecture",
    secteur: "Architecture / Ingénierie",
    domain: "atelier-nuances.fr",
    address: "41 quai des Chartrons, 33000 Bordeaux",
    siret: "88765432100012",
    icon: "mdi:compass-outline",
    color: "#7c3aed",
    contrat: "ESSENTIEL",
    options: {
      Support: true,
      Monitoring: false,
      Curatif: true,
      Preventif: false,
      Hebergement: false,
    },
    sites: [{ name: "Atelier Bordeaux", address: "41 quai des Chartrons, 33000 Bordeaux" }],
  },
  {
    key: "mairie",
    name: "Mairie de Saint-Aubin-les-Prés",
    secteur: "Collectivité / Administration",
    domain: "saint-aubin-les-pres.fr",
    address: "1 place de la République, 44120 Saint-Aubin-les-Prés",
    siret: "21440123400019",
    icon: "mdi:town-hall",
    color: "#0e7490",
    contrat: "PROFESSIONNEL",
    options: {
      Support: true,
      Monitoring: true,
      Curatif: true,
      Preventif: true,
      Hebergement: false,
    },
    sites: [
      { name: "Hôtel de ville", address: "1 place de la République, 44120 Saint-Aubin-les-Prés" },
      { name: "Médiathèque", address: "6 rue des Écoles, 44120 Saint-Aubin-les-Prés" },
    ],
  },
  {
    key: "hotel",
    name: "Hôtel Le Belvédère",
    secteur: "Hôtellerie / Restauration",
    domain: "hotel-belvedere-annecy.fr",
    address: "17 route du Lac, 74000 Annecy",
    siret: "75321456900028",
    icon: "mdi:bed-outline",
    color: "#be185d",
    contrat: "PROFESSIONNEL",
    options: {
      Support: true,
      Monitoring: true,
      Curatif: true,
      Preventif: false,
      Hebergement: true,
    },
    sites: [{ name: "Hôtel", address: "17 route du Lac, 74000 Annecy" }],
  },
  {
    key: "industrie",
    name: "Mécanique de Précision Roux",
    secteur: "Industrie",
    domain: "roux-mecanique.fr",
    address: "ZI des Forges, 42000 Saint-Étienne",
    siret: "32198765400056",
    icon: "mdi:cog-outline",
    color: "#475569",
    contrat: "PREMIUM",
    options: { Support: true, Monitoring: true, Curatif: true, Preventif: true, Hebergement: true },
    sites: [
      { name: "Usine Saint-Étienne", address: "ZI des Forges, 42000 Saint-Étienne" },
      { name: "Bureau d'études", address: "9 rue Balay, 42000 Saint-Étienne" },
    ],
  },
];

// Contacts : [prénom, nom, sexe, poste, principal?]
const CONTACTS = {
  boulangerie: [
    ["Hélène", "Morin", "madame", "Gérante", true],
    ["Julien", "Morin", "monsieur", "Responsable production"],
    ["Sophie", "Baron", "madame", "Comptable"],
    ["Kevin", "Dumas", "monsieur", "Responsable boutique Saint-Cyr"],
  ],
  cabinet: [
    ["Philippe", "Lefèvre", "monsieur", "Avocat associé", true],
    ["Claire", "Vasseur", "madame", "Avocate associée"],
    ["Inès", "Benali", "madame", "Assistante juridique"],
    ["Thomas", "Girard", "monsieur", "Collaborateur"],
    ["Nadia", "Fontaine", "madame", "Office manager"],
  ],
  clinique: [
    ["Camille", "Rousseau", "madame", "Vétérinaire directrice", true],
    ["Antoine", "Perrin", "monsieur", "Vétérinaire"],
    ["Laura", "Masson", "madame", "ASV - accueil"],
  ],
  transports: [
    ["Marc", "Garnier", "monsieur", "PDG", true],
    ["Valérie", "Leclerc", "madame", "DAF"],
    ["Yann", "Le Goff", "monsieur", "Responsable exploitation"],
    ["Sarah", "Duhamel", "madame", "Responsable RH"],
    ["Mehdi", "Haddad", "monsieur", "Chef de quai Arras"],
  ],
  archi: [
    ["Elsa", "Marchand", "madame", "Architecte associée", true],
    ["Hugo", "Lambert", "monsieur", "Dessinateur projeteur"],
  ],
  mairie: [
    ["Bernard", "Chevalier", "monsieur", "Directeur général des services", true],
    ["Martine", "Roy", "madame", "Secrétaire de mairie"],
    ["Lucie", "Caron", "madame", "Responsable médiathèque"],
    ["Patrick", "Noël", "monsieur", "Élu délégué au numérique"],
  ],
  hotel: [
    ["Isabelle", "Faure", "madame", "Directrice", true],
    ["Romain", "Blanc", "monsieur", "Chef de réception"],
    ["Chloé", "Gauthier", "madame", "Responsable marketing"],
  ],
  industrie: [
    ["Laurent", "Roux", "monsieur", "Directeur général", true],
    ["Stéphanie", "Mercier", "madame", "Responsable qualité"],
    ["Damien", "Bertrand", "monsieur", "Responsable méthodes"],
    ["Émilie", "Robin", "madame", "Assistante de direction"],
  ],
};

const PRESTATAIRES = [
  {
    nom: "Orange Business",
    type: "Opérateur",
    email: "support-pro@orange-business.example",
    telephone: "39 01",
    site_web: "https://www.orange-business.example",
    adresse: "Service clients entreprises",
    notes: "Fibre FTTO et liens SDSL. Ouverture de ticket au 3901, délai GTR 4h.",
    contacts: [["Nicolas", "Barre", "n.barre@orange-business.example", "06 12 45 78 90"]],
    clients: {
      transports: "Opérateur fibre",
      mairie: "Opérateur fibre",
      industrie: "Opérateur SDSL",
    },
  },
  {
    nom: "Bouygues Telecom Entreprises",
    type: "Opérateur",
    email: "pro@bouygues-entreprises.example",
    telephone: "0 800 94 00 00",
    site_web: "https://www.bouygues-entreprises.example",
    notes: "Fibre mutualisée et 4G de secours.",
    contacts: [["Aurélie", "Vidal", "a.vidal@bouygues-entreprises.example", "06 33 21 54 87"]],
    clients: { boulangerie: "Fibre + 4G backup", archi: "Fibre", hotel: "Fibre" },
  },
  {
    nom: "Infotel Distribution",
    type: "Fournisseur matériel",
    email: "commandes@infotel-distrib.example",
    telephone: "04 72 00 11 22",
    site_web: "https://www.infotel-distrib.example",
    adresse: "18 rue de l'Innovation, 69100 Villeurbanne",
    notes: "Grossiste postes, serveurs Dell/HPE et périphériques. Livraison J+1.",
    contacts: [
      ["Fabrice", "Joly", "f.joly@infotel-distrib.example", "06 78 54 12 33"],
      ["Mélanie", "Picard", "m.picard@infotel-distrib.example", "04 72 00 11 25"],
    ],
    clients: {
      cabinet: "Fournisseur postes",
      clinique: "Fournisseur postes",
      industrie: "Fournisseur serveurs",
    },
  },
  {
    nom: "TéléphoNet",
    type: "Téléphonie",
    email: "support@telephonet.example",
    telephone: "09 70 12 34 56",
    site_web: "https://www.telephonet.example",
    notes: "Standard IPBX hébergé, postes Yealink. Astreinte 8h-19h.",
    contacts: [["Grégory", "Lemoine", "g.lemoine@telephonet.example", "06 45 87 12 09"]],
    clients: { cabinet: "Standard téléphonique", hotel: "Standard + DECT", transports: "Standard" },
  },
  {
    nom: "CopiServices Ouest",
    type: "Maintenance copieurs",
    email: "sav@copiservices.example",
    telephone: "02 40 11 22 33",
    notes: "Contrat coût copie Ricoh. Intervention sous 8h ouvrées.",
    contacts: [["Olivier", "Renaud", "o.renaud@copiservices.example", "06 11 98 76 54"]],
    clients: { mairie: "Copieurs", cabinet: "Copieurs" },
  },
  {
    nom: "Elec'Pro Câblage",
    type: "Câblage / Électricité",
    email: "contact@elecpro-cablage.example",
    telephone: "04 77 45 89 12",
    notes: "Baies, brassage cat6a, fibre inter-bâtiments.",
    contacts: [["Sébastien", "Muller", "s.muller@elecpro-cablage.example", "06 54 32 10 98"]],
    clients: { industrie: "Câblage usine", transports: "Câblage entrepôt" },
  },
  {
    nom: "SecuData Cloud",
    type: "Hébergeur",
    email: "noc@secudata.example",
    telephone: "01 84 60 70 80",
    site_web: "https://www.secudata.example",
    notes: "Hébergement HDS, réplication des sauvegardes hors site.",
    statut: "actif",
    contacts: [["Pauline", "Hamon", "p.hamon@secudata.example", "06 21 43 65 87"]],
    clients: { clinique: "Sauvegarde externalisée", cabinet: "Hébergement", industrie: "PRA" },
  },
  {
    nom: "LogiCompta Solutions",
    type: "Éditeur logiciel",
    email: "assistance@logicompta.example",
    telephone: "05 56 00 98 76",
    notes: "Éditeur du logiciel de gestion commerciale et caisse.",
    statut: "inactif",
    contacts: [],
    clients: { boulangerie: "Logiciel de caisse" },
  },
];

const TECHNICIANS = [
  ["Alexandre Martin", "alexandre.martin"],
  ["Manon Dubois", "manon.dubois"],
  ["Nathan Petit", "nathan.petit"],
  ["Léa Bernard", "lea.bernard"],
];

const TICKET_CATEGORIES = [
  [
    "demo-sec-infra",
    "Infrastructure",
    [
      ["demo-cat-reseau", "Réseau / Internet"],
      ["demo-cat-serveur", "Serveur"],
      ["demo-cat-backup", "Sauvegarde"],
    ],
  ],
  [
    "demo-sec-poste",
    "Poste de travail",
    [
      ["demo-cat-poste", "Poste / Matériel"],
      ["demo-cat-impression", "Impression"],
      ["demo-cat-logiciel", "Logiciel métier"],
    ],
  ],
  [
    "demo-sec-cloud",
    "Messagerie & Cloud",
    [
      ["demo-cat-mail", "Messagerie"],
      ["demo-cat-m365", "Microsoft 365"],
      ["demo-cat-secu", "Sécurité"],
    ],
  ],
  [
    "demo-sec-compte",
    "Comptes & accès",
    [
      ["demo-cat-compte", "Comptes utilisateurs"],
      ["demo-cat-telephonie", "Téléphonie"],
    ],
  ],
];

const CATEGORY_NAMES = Object.fromEntries(
  TICKET_CATEGORIES.flatMap(([, , cats]) => cats.map(([id, name]) => [id, name])),
);

const TICKET_TAGS = [
  ["vip", "#dc2626"],
  ["à rappeler", "#f59e0b"],
  ["attente fournisseur", "#6366f1"],
  ["sécurité", "#be123c"],
  ["projet", "#0ea5e9"],
];

// [client, titre, description, catégorie, type, priorité, statut, canal, âge (jours), commentaires[[interne?, texte, auteur 'tech'|'contact']], tags]
const TICKETS = [
  [
    "boulangerie",
    "Caisse de la boutique Saint-Cyr ne s'allume plus",
    "Depuis ce matin, la caisse tactile de la boutique de Saint-Cyr reste sur écran noir. Les ventes sont faites à la main.",
    "demo-cat-poste",
    "incident",
    "urgent",
    "in_progress",
    "phone",
    0.2,
    [
      [
        false,
        "Bonjour Kevin, nous prenons en charge. Pouvez-vous vérifier que le voyant de l'alimentation est allumé ?",
        "tech",
      ],
      [false, "Le voyant est orange, il clignote.", "contact"],
      [
        true,
        "Probable alimentation HS. Une alim de spare est en stock à l'atelier, je passe ce midi.",
        "tech",
      ],
    ],
    ["vip"],
  ],
  [
    "boulangerie",
    "Imprimante du laboratoire hors ligne",
    "L'imprimante des bons de fabrication au labo de Joué apparaît hors ligne sur tous les postes.",
    "demo-cat-impression",
    "incident",
    "normal",
    "resolved",
    "email",
    6,
    [
      [
        false,
        "Après redémarrage du switch du labo, l'imprimante a récupéré son IP. Nous avons fixé l'adresse en réservation DHCP pour éviter le problème.",
        "tech",
      ],
    ],
    [],
  ],
  [
    "boulangerie",
    "Création d'une adresse mail pour la nouvelle vendeuse",
    "Merci de créer une boîte mail pour Mme Aline Petit qui arrive lundi en boutique.",
    "demo-cat-compte",
    "demande",
    "low",
    "closed",
    "web",
    21,
    [[false, "Boîte aline.petit@morin-boulangerie.fr créée, identifiants remis à Hélène.", "tech"]],
    [],
  ],
  [
    "cabinet",
    "Accès VPN impossible depuis le domicile",
    "Maître Girard n'arrive plus à se connecter au VPN depuis chez lui : « délai d'attente dépassé ».",
    "demo-cat-reseau",
    "incident",
    "high",
    "in_progress",
    "phone",
    1,
    [
      [
        false,
        "Pouvez-vous nous confirmer que vous êtes bien connecté à Internet et nous envoyer une capture du message ?",
        "tech",
      ],
      [false, "Capture envoyée par mail. Je suis bien connecté, le reste fonctionne.", "contact"],
      [
        true,
        "Le certificat client du poste a expiré le 10/12. Renouvellement en cours via la console FortiClient EMS.",
        "tech",
      ],
    ],
    ["vip"],
  ],
  [
    "cabinet",
    "Mail suspect reçu par l'assistante",
    "Inès a reçu un mail se présentant comme un huissier avec une pièce jointe .zip. Elle n'a pas ouvert la pièce jointe.",
    "demo-cat-secu",
    "incident",
    "high",
    "resolved",
    "email",
    3,
    [
      [
        false,
        "Merci pour le signalement, c'est bien du phishing. L'expéditeur a été bloqué sur l'antispam et le message purgé de toutes les boîtes.",
        "tech",
      ],
    ],
    ["sécurité"],
  ],
  [
    "cabinet",
    "Commande de deux écrans 27 pouces",
    "Pour les postes de Me Vasseur et Me Lefèvre, merci de nous faire une proposition.",
    "demo-cat-poste",
    "demande",
    "low",
    "open",
    "web",
    2,
    [],
    ["projet"],
  ],
  [
    "cabinet",
    "Lenteurs sur le logiciel de gestion de dossiers",
    "Le logiciel met plus d'une minute à ouvrir un dossier client depuis hier après-midi.",
    "demo-cat-logiciel",
    "incident",
    "normal",
    "pending",
    "phone",
    4,
    [
      [
        true,
        "Base SQL fragmentée et disque du serveur à 92 %. Purge des journaux faite, en attente du retour de l'éditeur pour la réindexation.",
        "tech",
      ],
    ],
    ["attente fournisseur"],
  ],
  [
    "clinique",
    "Sauvegarde de cette nuit en échec",
    "Le rapport de sauvegarde Veeam indique un échec sur le job « Serveur-Clinique ».",
    "demo-cat-backup",
    "incident",
    "high",
    "in_progress",
    "api",
    0.4,
    [
      [
        true,
        "Le NAS cible est plein (98 %). Rotation des points de restauration ajustée de 30 à 21 jours, relance du job manuelle en cours.",
        "tech",
      ],
    ],
    [],
  ],
  [
    "clinique",
    "Nouveau poste pour l'accueil de Villeurbanne",
    "Préparer un poste pour l'ASV de l'annexe avec le logiciel vétérinaire et l'imprimante d'étiquettes.",
    "demo-cat-poste",
    "installation",
    "normal",
    "open",
    "web",
    5,
    [],
    ["projet"],
  ],
  [
    "clinique",
    "Téléphone de la salle de consultation 2 muet",
    "On n'entend pas l'interlocuteur sur le poste de la consultation 2.",
    "demo-cat-telephonie",
    "incident",
    "normal",
    "closed",
    "phone",
    15,
    [[false, "Combiné remplacé, problème résolu.", "tech"]],
    [],
  ],
  [
    "transports",
    "Panne Internet entrepôt Arras",
    "Plus d'Internet ni de téléphone sur le site d'Arras depuis 7h. Les terminaux de quai ne remontent plus les scans.",
    "demo-cat-reseau",
    "incident",
    "urgent",
    "resolved",
    "phone",
    2,
    [
      [
        false,
        "Incident opérateur confirmé (coupure fibre sur la zone). Bascule automatique sur le lien 4G de secours effective à 7h42.",
        "tech",
      ],
      [false, "Merci, les scans remontent à nouveau.", "contact"],
      [true, "Fibre rétablie à 14h10 par l'opérateur, retour sur lien principal OK.", "tech"],
    ],
    ["vip"],
  ],
  [
    "transports",
    "Ajout de 3 comptes intérimaires",
    "Trois intérimaires arrivent lundi au quai de Lomme, besoin de sessions sur les terminaux.",
    "demo-cat-compte",
    "demande",
    "normal",
    "open",
    "email",
    1,
    [],
    ["à rappeler"],
  ],
  [
    "transports",
    "Renouvellement des licences Microsoft 365",
    "Les licences Business Standard arrivent à échéance fin janvier. Faire le point sur le nombre de licences utilisées.",
    "demo-cat-m365",
    "demande",
    "low",
    "pending",
    "web",
    9,
    [
      [
        false,
        "Nous avons 42 licences actives pour 38 utilisateurs réels. Nous proposons de réduire à 40 au renouvellement, à valider de votre côté.",
        "tech",
      ],
    ],
    [],
  ],
  [
    "transports",
    "Écran bleu récurrent sur le PC de la DAF",
    "Le PC de Valérie redémarre avec un écran bleu plusieurs fois par jour.",
    "demo-cat-poste",
    "incident",
    "high",
    "in_progress",
    "phone",
    3,
    [
      [
        true,
        "Minidump : pilote de la station d'accueil USB-C. Mise à jour du firmware Dell planifiée ce soir.",
        "tech",
      ],
    ],
    [],
  ],
  [
    "archi",
    "Licence AutoCAD expirée",
    "Hugo ne peut plus ouvrir AutoCAD, le logiciel indique que la licence a expiré.",
    "demo-cat-logiciel",
    "incident",
    "high",
    "resolved",
    "phone",
    8,
    [
      [
        false,
        "Le renouvellement Autodesk avait été fait mais pas réaffecté à Hugo. C'est corrigé, merci de vous déconnecter / reconnecter.",
        "tech",
      ],
    ],
    [],
  ],
  [
    "archi",
    "Partage du NAS lent pour les gros fichiers",
    "L'ouverture des maquettes Revit depuis le NAS prend plusieurs minutes.",
    "demo-cat-serveur",
    "incident",
    "normal",
    "open",
    "email",
    1,
    [],
    [],
  ],
  [
    "mairie",
    "Site internet de la mairie inaccessible",
    "Plusieurs administrés signalent que le site n'affiche plus qu'une page blanche.",
    "demo-cat-reseau",
    "incident",
    "high",
    "resolved",
    "phone",
    12,
    [
      [
        false,
        "Le certificat SSL n'avait pas été renouvelé chez l'hébergeur. Renouvelé, le site est de nouveau accessible.",
        "tech",
      ],
    ],
    [],
  ],
  [
    "mairie",
    "Postes de la médiathèque à réinstaller",
    "Les 6 postes publics de la médiathèque sont très lents et doivent être réinstallés avant les vacances.",
    "demo-cat-poste",
    "installation",
    "normal",
    "in_progress",
    "web",
    10,
    [
      [
        false,
        "Masterisation prévue le 17/12 matin, la médiathèque sera fermée au public jusqu'à 12h.",
        "tech",
      ],
      [false, "C'est noté, nous affichons l'information.", "contact"],
    ],
    ["projet"],
  ],
  [
    "mairie",
    "Demande d'accès au dossier « Urbanisme » pour le nouvel élu",
    "Merci de donner à M. Noël un accès en lecture au partage Urbanisme.",
    "demo-cat-compte",
    "demande",
    "low",
    "closed",
    "email",
    25,
    [[false, "Droits ajoutés en lecture seule.", "tech"]],
    [],
  ],
  [
    "hotel",
    "Wi-Fi clients très lent au 2e étage",
    "Plusieurs clients se plaignent du Wi-Fi au 2e étage, surtout le soir.",
    "demo-cat-reseau",
    "incident",
    "high",
    "in_progress",
    "phone",
    1.5,
    [
      [
        true,
        "La borne AP-2E sature (45 clients). Ajout d'une borne prévu, en attendant on limite le débit par client à 10 Mb/s.",
        "tech",
      ],
    ],
    ["vip"],
  ],
  [
    "hotel",
    "Impression des factures impossible à la réception",
    "L'imprimante de la réception affiche « bourrage » alors qu'il n'y a pas de papier coincé.",
    "demo-cat-impression",
    "incident",
    "normal",
    "resolved",
    "phone",
    7,
    [[false, "Capteur nettoyé, impression OK.", "tech"]],
    [],
  ],
  [
    "hotel",
    "Mise en place de la signature mail du personnel",
    "Uniformiser la signature mail de tous les collaborateurs avec le nouveau logo.",
    "demo-cat-mail",
    "demande",
    "low",
    "open",
    "web",
    4,
    [],
    [],
  ],
  [
    "industrie",
    "Arrêt du serveur ERP",
    "Le serveur ERP ne répond plus, la production ne peut plus saisir les OF.",
    "demo-cat-serveur",
    "incident",
    "urgent",
    "resolved",
    "api",
    5,
    [
      [
        false,
        "Service SQL arrêté suite à une mise à jour Windows. Service relancé et mise à jour reportée en fenêtre de maintenance.",
        "tech",
      ],
      [true, "Penser à exclure ce serveur des MAJ automatiques.", "tech"],
    ],
    [],
  ],
  [
    "industrie",
    "Alerte antivirus sur le poste du bureau d'études",
    "Bitdefender a mis en quarantaine un fichier sur BE-PC03.",
    "demo-cat-secu",
    "incident",
    "high",
    "pending",
    "api",
    2,
    [
      [
        true,
        "Faux positif probable (macro d'un fichier Excel fournisseur). Analyse soumise à l'éditeur.",
        "tech",
      ],
    ],
    ["sécurité", "attente fournisseur"],
  ],
  [
    "industrie",
    "Étude remplacement du pare-feu",
    "Le pare-feu arrive en fin de support en 2027, merci de préparer une étude de remplacement.",
    "demo-cat-reseau",
    "demande",
    "normal",
    "open",
    "email",
    6,
    [],
    ["projet"],
  ],
  [
    "industrie",
    "Ajout d'un poste au poste de contrôle qualité",
    "Besoin d'un PC avec le logiciel de métrologie connecté au bras de mesure.",
    "demo-cat-poste",
    "installation",
    "normal",
    "in_progress",
    "web",
    8,
    [],
    [],
  ],
];

// ---------------------------------------------------------------------------
// Purge
// ---------------------------------------------------------------------------
const EQUIPMENT_TABLES = [
  "v_b_clients_m_servers",
  "v_b_clients_m_stockage",
  "v_b_clients_m_firewall",
  "v_b_clients_m_switch",
  "v_b_clients_m_wifi",
  "v_b_clients_m_routeur",
  "v_b_clients_m_internet",
  "v_b_clients_m_toip",
  "v_b_clients_m_alimentation",
  "v_b_clients_m_ordinateurs",
  "v_b_clients_m_antivirus",
  "v_b_clients_m_antispam",
  "v_b_clients_m_ndd",
  "v_b_clients_m_ssl",
  "v_b_clients_m_licences",
  "v_b_clients_m_save",
];

async function purge(client) {
  const { rows } = await client.query(
    `SELECT id FROM v_b_clients WHERE client_number LIKE 'DEMO-%'`,
  );
  const ids = rows.map((r) => r.id);
  const techs = (
    await client.query(`SELECT id FROM v_b_users WHERE email LIKE '%@demo.veritas.test'`)
  ).rows.map((r) => r.id);
  if (ids.length) {
    const tickets = (
      await client.query(`SELECT id FROM v_b_tickets WHERE client_id = ANY($1)`, [ids])
    ).rows.map((r) => r.id);
    for (const t of [
      "v_b_ticket_comments",
      "v_b_ticket_activity",
      "v_b_ticket_status_history",
      "v_b_ticket_tag_links",
      "v_b_ticket_assignees",
      "v_b_ticket_watchers",
    ]) {
      await client.query(`DELETE FROM ${t} WHERE ticket_id = ANY($1)`, [tickets]);
    }
    await client.query(`DELETE FROM v_b_events WHERE client_id = ANY($1) OR ticket_id = ANY($2)`, [
      ids,
      tickets,
    ]);
    await client.query(`DELETE FROM v_b_tickets WHERE id = ANY($1)`, [tickets]);
    for (const t of EQUIPMENT_TABLES)
      await client.query(`DELETE FROM ${t} WHERE client_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM v_b_clients_m_logs WHERE client_id = ANY($1)`, [ids]);
    const contacts = (
      await client.query(`SELECT id FROM v_b_contacts WHERE client_id = ANY($1)`, [ids])
    ).rows.map((r) => r.id);
    await client.query(
      `DELETE FROM v_b_contact_client_links WHERE client_id = ANY($1) OR contact_id = ANY($2)`,
      [ids, contacts],
    );
    await client.query(`DELETE FROM v_b_contact_site_links WHERE client_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM v_b_contacts_logs WHERE contact_id = ANY($1)`, [contacts]);
    await client.query(`DELETE FROM v_b_contacts WHERE id = ANY($1)`, [contacts]);
    await client.query(`DELETE FROM v_b_prestataire_client_links WHERE client_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM v_b_client_tag_links WHERE client_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM v_b_clients_logs WHERE client_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM v_b_clients WHERE id = ANY($1)`, [ids]);
  }
  if (techs.length) {
    await client.query(
      `DELETE FROM v_b_events WHERE user_id = ANY($1) OR assigned_user_id = ANY($1)`,
      [techs],
    );
    await client.query(`DELETE FROM v_b_team_members WHERE user_id = ANY($1)`, [techs]);
    await client.query(`DELETE FROM v_b_user_profiles WHERE user_id = ANY($1)`, [techs]);
    await client.query(`DELETE FROM v_b_users WHERE id = ANY($1)`, [techs]);
  }
  const prest = (
    await client.query(`SELECT id FROM v_b_prestataires WHERE notes LIKE '%[démo]'`)
  ).rows.map((r) => r.id);
  await client.query(`DELETE FROM v_b_prestataire_contacts WHERE prestataire_id = ANY($1)`, [
    prest,
  ]);
  await client.query(`DELETE FROM v_b_prestataire_client_links WHERE prestataire_id = ANY($1)`, [
    prest,
  ]);
  await client.query(`DELETE FROM v_b_prestataires WHERE id = ANY($1)`, [prest]);
  await client.query(
    `DELETE FROM v_b_teams WHERE name = 'Support N1 (démo)' OR name = 'Infrastructure (démo)'`,
  );
  await client.query(`DELETE FROM v_b_ticket_categories WHERE id LIKE 'demo-cat-%'`);
  await client.query(`DELETE FROM v_b_ticket_category_sections WHERE id LIKE 'demo-sec-%'`);
  console.log(
    `Purge : ${ids.length} entreprises, ${techs.length} techniciens, ${prest.length} prestataires de démo supprimés.`,
  );
}

// ---------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------
async function insertReturning(client, table, obj, ret = "id") {
  const keys = Object.keys(obj);
  const vals = keys.map((k) => obj[k]);
  const sql = `INSERT INTO ${table} (${keys.map((k) => `"${k}"`).join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING ${ret}`;
  return (await client.query(sql, vals)).rows[0];
}

async function seedAll(client) {
  const admin = (
    await client.query(
      `SELECT id FROM v_b_users WHERE role = 'admin' AND is_active ORDER BY created_at NULLS LAST LIMIT 1`,
    )
  ).rows[0];
  if (!admin) throw new Error("Aucun administrateur actif trouvé.");

  // --- Techniciens -----------------------------------------------------------
  const agentProfile =
    (
      await client
        .query(`SELECT name FROM v_b_users_profiles WHERE name = 'Agent' LIMIT 1`)
        .catch(() => ({ rows: [] }))
    ).rows[0]?.name || null;
  const techIds = [];
  const unusableHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
  for (const [name, login] of TECHNICIANS) {
    const id = crypto.randomUUID();
    await insertReturning(client, "v_b_users", {
      id,
      username: name,
      email: `${login}@demo.veritas.test`,
      role: "utilisateur",
      profile: agentProfile,
      password_hash: unusableHash,
      is_active: true,
      created_at: utcNaive(daysAgo(200)),
      last_login_at: utcNaive(daysAgo(rand() * 2, 8)),
    });
    if (agentProfile)
      await client.query(
        `INSERT INTO v_b_user_profiles (user_id, profile_name) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [id, agentProfile],
      );
    techIds.push(id);
  }
  const allAgents = [admin.id, ...techIds];
  const teamSupport = await insertReturning(client, "v_b_teams", {
    name: "Support N1 (démo)",
    description: "Hotline et demandes utilisateurs",
    color: "#0ea5e9",
    icon: "mdi:headset",
    is_active: true,
    display_order: 1,
  });
  const teamInfra = await insertReturning(client, "v_b_teams", {
    name: "Infrastructure (démo)",
    description: "Réseau, serveurs, sauvegardes",
    color: "#7c3aed",
    icon: "mdi:server-network",
    is_active: true,
    display_order: 2,
  });
  for (const [i, uid] of techIds.entries()) {
    await client.query(
      `INSERT INTO v_b_team_members (team_id, user_id, is_leader) VALUES ($1, $2, $3)`,
      [i < 2 ? teamSupport.id : teamInfra.id, uid, i % 2 === 0],
    );
  }

  // --- Catégories / tags tickets ---------------------------------------------
  for (const [secId, secName, cats] of TICKET_CATEGORIES) {
    await client.query(
      `INSERT INTO v_b_ticket_category_sections (id, name, enabled, created_at, updated_at) VALUES ($1, $2, true, NOW(), NOW()) ON CONFLICT (id) DO NOTHING`,
      [secId, secName],
    );
    for (const [catId, catName] of cats) {
      await client.query(
        `INSERT INTO v_b_ticket_categories (id, section, name, enabled, created_at, updated_at) VALUES ($1, $2, $3, true, NOW(), NOW()) ON CONFLICT (id) DO NOTHING`,
        [catId, secName, catName],
      );
    }
  }
  const tagIds = {};
  for (const [label, color] of TICKET_TAGS) {
    const existing = (
      await client.query(`SELECT id FROM v_b_ticket_tags WHERE lower(label) = lower($1)`, [label])
    ).rows[0];
    tagIds[label] =
      existing?.id || (await insertReturning(client, "v_b_ticket_tags", { label, color })).id;
  }

  // --- Entreprises, sites, contacts -----------------------------------------
  const clientIds = {};
  const contactIds = {};
  const siteIds = {};
  let n = 1;
  for (const c of DEMO_CLIENTS) {
    const sites = c.sites.map((s, i) => {
      const [street, rest = ""] = s.address.split(/, (?=\d{5})/);
      const [, postal = "", city = ""] = rest.match(/^(\d{5}) (.+)$/) || [];
      return {
        id: `site-${c.key}-${i + 1}`,
        name: s.name,
        addressStreet: street,
        addressPostalCode: postal,
        addressCity: city,
        addressCountry: "France",
        notes: "",
        isPrimary: i === 0,
        sortOrder: i,
      };
    });
    siteIds[c.key] = sites.map((s) => s.id);
    const created = daysAgo(120 + n * 37);
    const row = await insertReturning(client, "v_b_clients", {
      name: c.name,
      client_number: `DEMO-${String(n).padStart(2, "0")}`,
      secteur: c.secteur,
      address: c.address,
      siret: c.siret,
      statut: "actif",
      icon: c.icon,
      icon_color: c.color,
      // Account manager shown in the client portal: a fictional demo technician, never a real account.
      commercial_id: techIds[n % techIds.length],
      contrat: JSON.stringify({
        sla: SLA,
        type: c.contrat,
        debut: created.toISOString().slice(0, 10),
        expiration: new Date(created.getTime() + 3 * 365 * DAY).toISOString().slice(0, 10),
        suspendu: false,
      }),
      options: JSON.stringify(c.options),
      sites: JSON.stringify(sites),
      modules: JSON.stringify({}),
      created_at: utcNaive(created),
      updated_at: utcNaive(daysAgo(rand() * 20)),
    });
    clientIds[c.key] = row.id;
    contactIds[c.key] = [];
    for (const [i, [prenom, nom, sexe, poste, primary]] of CONTACTS[c.key].entries()) {
      const email = `${slug(prenom)}.${slug(nom)}@${c.domain}`;
      const tel = `0${pick([1, 2, 3, 4, 5, 6, 7])} ${Array.from({ length: 4 }, () => String(Math.floor(rand() * 90) + 10)).join(" ")}`;
      const mobile = `06 ${Array.from({ length: 4 }, () => String(Math.floor(rand() * 90) + 10)).join(" ")}`;
      const communications = [
        { id: crypto.randomUUID(), type: "email", value: email, isPrimary: true, sortOrder: 0 },
        { id: crypto.randomUUID(), type: "telephone", value: tel, isPrimary: true, sortOrder: 1 },
        {
          id: crypto.randomUUID(),
          type: "telephone",
          value: mobile,
          isPrimary: false,
          sortOrder: 2,
        },
      ];
      const ct = await insertReturning(client, "v_b_contacts", {
        nom,
        prenom,
        sexe,
        email,
        telephone: tel,
        poste: primary ? "CONTACT PRINCIPAL" : poste,
        statut: "actif",
        client_id: row.id,
        communications: JSON.stringify(communications),
        created_at: utcNaive(created),
        updated_at: utcNaive(created),
      });
      await client.query(
        `INSERT INTO v_b_contact_client_links (contact_id, client_id, poste, is_primary) VALUES ($1, $2, $3, $4)`,
        [ct.id, row.id, poste, Boolean(primary)],
      );
      const site = sites[i % sites.length];
      await client.query(
        `INSERT INTO v_b_contact_site_links (contact_id, client_id, site_id, is_primary) VALUES ($1, $2, $3, true) ON CONFLICT DO NOTHING`,
        [ct.id, row.id, site.id],
      );
      contactIds[c.key].push(ct.id);
    }
    n++;
  }

  // --- Prestataires ----------------------------------------------------------
  for (const p of PRESTATAIRES) {
    const [first] = p.contacts;
    const row = await insertReturning(client, "v_b_prestataires", {
      nom: p.nom,
      type: p.type,
      email: p.email,
      telephone: p.telephone,
      site_web: p.site_web || null,
      adresse: p.adresse || null,
      notes: `${p.notes} [démo]`,
      statut: p.statut || "actif",
      contact_prenom: first?.[0] || null,
      contact_nom: first?.[1] || null,
    });
    for (const [i, [prenom, nom, email, telephone]] of p.contacts.entries()) {
      await client.query(
        `INSERT INTO v_b_prestataire_contacts (prestataire_id, prenom, nom, email, telephone, sort_order) VALUES ($1, $2, $3, $4, $5, $6)`,
        [row.id, prenom, nom, email, telephone, i],
      );
    }
    for (const [key, role] of Object.entries(p.clients)) {
      await client.query(
        `INSERT INTO v_b_prestataire_client_links (prestataire_id, client_id, role) VALUES ($1, $2, $3)`,
        [row.id, clientIds[key], role],
      );
    }
  }

  // --- Matériel & services ---------------------------------------------------
  const equipmentByClient = {};
  let equipmentCount = 0;
  for (const c of DEMO_CLIENTS) {
    equipmentByClient[c.key] = [];
    const items = DEMO_EQUIPMENT(c, { siteIds: siteIds[c.key], now: NOW, rand });
    for (const it of items) {
      const cols = {
        client_id: clientIds[c.key],
        item_key: it.item_key || `${slug(it.name)}-${crypto.randomUUID().slice(0, 8)}`,
        name: it.name,
        data: JSON.stringify(it.data),
        is_active: it.is_active !== false,
        created_at: daysAgo(90 + Math.floor(rand() * 200)),
      };
      Object.assign(cols, it.extra || {});
      const row = await insertReturning(client, `v_b_clients_m_${it.family}`, cols);
      equipmentByClient[c.key].push({ id: row.id, family: it.family, name: it.name });
      equipmentCount++;
    }
  }

  // --- Tickets ---------------------------------------------------------------
  const ticketsByClient = {};
  for (const [i, t] of TICKETS.entries()) {
    const [ck, title, description, category, type, priority, status, channel, age, comments, tags] =
      t;
    const clientId = clientIds[ck];
    const contacts = contactIds[ck];
    const requester = contacts[i % contacts.length];
    const createdAt = new Date(NOW.getTime() - age * DAY - Math.floor(rand() * 4) * HOUR);
    const policy = SLA.byPriority[priority];
    const assigned = status === "open" && i % 3 === 0 ? null : allAgents[1 + (i % techIds.length)];
    const firstResponseAt = comments.length
      ? new Date(createdAt.getTime() + Math.min(policy.firstResponseHours * HOUR * 0.6, 45 * 60000))
      : null;
    const resolvedAt = ["resolved", "closed"].includes(status)
      ? new Date(createdAt.getTime() + policy.resolutionHours * HOUR * (0.3 + rand() * 0.5))
      : null;
    const updatedAt =
      resolvedAt ||
      new Date(Math.min(NOW.getTime(), createdAt.getTime() + (comments.length + 1) * 2 * HOUR));
    const firstDue = new Date(createdAt.getTime() + policy.firstResponseHours * HOUR);
    const resDue = new Date(createdAt.getTime() + policy.resolutionHours * HOUR);
    const sla = {
      policy,
      enabled: true,
      priority,
      timeMode: "business_hours",
      firstResponseAt: firstResponseAt?.toISOString() || null,
      firstResponseDueAt: firstDue.toISOString(),
      resolutionDueAt: resDue.toISOString(),
      firstResponseBreached: firstResponseAt ? firstResponseAt > firstDue : NOW > firstDue,
      resolutionBreached: resolvedAt
        ? resolvedAt > resDue
        : NOW > resDue && !["pending"].includes(status),
    };
    const eq = equipmentByClient[ck].find(
      (e) =>
        (category === "demo-cat-serveur" && e.family === "servers") ||
        (category === "demo-cat-backup" && e.family === "save") ||
        (category === "demo-cat-reseau" && ["firewall", "internet", "wifi"].includes(e.family)),
    );
    const row = await insertReturning(
      client,
      "v_b_tickets",
      {
        title,
        description: `<p>${description}</p>`,
        status,
        priority,
        type,
        channel,
        client_id: clientId,
        requester_contact_id: requester,
        assigned_user_id: assigned,
        created_by: channel === "web" || channel === "email" ? null : assigned || admin.id,
        // Tickets store the category name (as the app does), not its id.
        category: CATEGORY_NAMES[category] || category,
        created_at: createdAt,
        updated_at: updatedAt,
        resolved_at: resolvedAt,
        closed_at: status === "closed" ? new Date(resolvedAt.getTime() + 2 * DAY) : null,
        sla_info: JSON.stringify(sla),
        is_major_incident: priority === "urgent" && ck === "transports",
        equipment_info: JSON.stringify(
          eq
            ? {
                concerned: true,
                source: "veritas",
                equipmentId: eq.id,
                name: eq.name,
                type: FAMILY_TYPE[eq.family],
                clientId,
              }
            : { concerned: false },
        ),
        site_id: siteIds[ck][i % siteIds[ck].length],
      },
      "id, ticket_number",
    );
    (ticketsByClient[ck] ||= []).push({ ...row, title, status, assigned, createdAt });
    if (assigned)
      await client.query(
        `INSERT INTO v_b_ticket_assignees (ticket_id, user_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [row.id, assigned, createdAt],
      );
    await client.query(
      `INSERT INTO v_b_ticket_activity (ticket_id, action, actor_user_id, created_at) VALUES ($1, 'created', $2, $3)`,
      [row.id, assigned || admin.id, createdAt],
    );
    if (assigned)
      await client.query(
        `INSERT INTO v_b_ticket_activity (ticket_id, action, field, new_value, actor_user_id, created_at) VALUES ($1, 'assignee_added', 'assignee', $2::text, $2::uuid, $3)`,
        [row.id, assigned, new Date(createdAt.getTime() + 10 * 60000)],
      );
    // Historique de statut
    const path =
      {
        open: [],
        in_progress: ["in_progress"],
        pending: ["in_progress", "pending"],
        resolved: ["in_progress", "resolved"],
        closed: ["in_progress", "resolved", "closed"],
      }[status] || [];
    let prev = "open";
    for (const [k, s] of path.entries()) {
      const at =
        s === "resolved"
          ? resolvedAt
          : s === "closed"
            ? new Date(resolvedAt.getTime() + 2 * DAY)
            : new Date(createdAt.getTime() + (k + 1) * 30 * 60000);
      await client.query(
        `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [row.id, prev, s, assigned || admin.id, at],
      );
      await client.query(
        `INSERT INTO v_b_ticket_activity (ticket_id, action, field, old_value, new_value, actor_user_id, created_at) VALUES ($1, 'field_changed', 'status', $2, $3, $4, $5)`,
        [row.id, prev, s, assigned || admin.id, at],
      );
      prev = s;
    }
    for (const [k, [internal, text, who]] of comments.entries()) {
      const at = new Date(createdAt.getTime() + (k + 1) * 40 * 60000);
      await client.query(
        `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $5)`,
        [
          row.id,
          who === "tech" ? assigned || admin.id : null,
          `<p>${text}</p>`,
          internal,
          at > NOW ? NOW : at,
        ],
      );
    }
    for (const tag of tags)
      await client.query(
        `INSERT INTO v_b_ticket_tag_links (ticket_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [row.id, tagIds[tag]],
      );
  }

  // --- Planning --------------------------------------------------------------
  const ev = [];
  const C = clientIds;
  const T = (k, idx = 0) => ticketsByClient[k]?.[idx]?.id || null;
  // [offset jours ouvrés, h début, durée h, type, titre, client, technicien, description, ticket]
  const PLAN = [
    [
      -12,
      9,
      3,
      "maintenance_preventive",
      "Maintenance trimestrielle serveurs",
      "industrie",
      0,
      "Mises à jour, contrôle des journaux et des sauvegardes.",
    ],
    [
      -10,
      14,
      2,
      "intervention",
      "Remplacement switch labo",
      "boulangerie",
      1,
      "Switch 8 ports PoE remplacé au laboratoire de Joué.",
    ],
    [
      -8,
      9,
      4,
      "integration_monitoring",
      "Déploiement agents de supervision",
      "transports",
      2,
      "Installation des agents RMM sur les 30 postes de Lomme.",
    ],
    [
      -6,
      10,
      1.5,
      "presentation",
      "Revue de contrat annuelle",
      "cabinet",
      -1,
      "Bilan des tickets et feuille de route 2027.",
    ],
    [
      -5,
      14,
      3,
      "intervention",
      "Câblage baie Arras avec Elec'Pro",
      "transports",
      3,
      "Coordination avec le prestataire câblage.",
    ],
    [
      -4,
      9,
      2,
      "mise_a_jour",
      "Mise à jour firmware pare-feu",
      "cabinet",
      2,
      "Passage en FortiOS 7.4.x, fenêtre de maintenance validée.",
    ],
    [
      -3,
      8,
      2,
      "intervention",
      "Redémarrage serveur ERP + analyse",
      "industrie",
      0,
      "Suite à l'arrêt de l'ERP.",
      T("industrie", 0),
    ],
    [
      -2,
      13,
      2,
      "maintenance",
      "Nettoyage NAS sauvegarde",
      "clinique",
      3,
      "Purge des anciens points de restauration.",
    ],
    [
      -1,
      9,
      1,
      "intervention",
      "Remise en route caisse Saint-Cyr",
      "boulangerie",
      1,
      "Remplacement de l'alimentation.",
      T("boulangerie", 0),
    ],
    [
      0,
      9,
      3,
      "intervention",
      "Diagnostic Wi-Fi 2e étage",
      "hotel",
      2,
      "Relevé de couverture et ajout d'une borne.",
      T("hotel", 0),
    ],
    [
      0,
      14,
      2,
      "intervention",
      "Renouvellement certificat VPN",
      "cabinet",
      1,
      "Poste de Me Girard.",
      T("cabinet", 0),
    ],
    [
      1,
      9,
      2,
      "presentation",
      "Présentation offre sauvegarde externalisée",
      "archi",
      -1,
      "Avec SecuData Cloud.",
    ],
    [
      1,
      14,
      3,
      "intervention",
      "Installation poste accueil Villeurbanne",
      "clinique",
      3,
      "Poste + imprimante étiquettes.",
      T("clinique", 1),
    ],
    [
      2,
      9,
      4,
      "maintenance_preventive",
      "Masterisation postes médiathèque",
      "mairie",
      0,
      "6 postes publics, médiathèque fermée le matin.",
      T("mairie", 1),
    ],
    [
      2,
      14,
      2,
      "mise_a_jour",
      "Mise à jour firmware Dell PC DAF",
      "transports",
      2,
      "Correctif écran bleu.",
      T("transports", 3),
    ],
    [
      3,
      10,
      2,
      "intervention",
      "Installation poste contrôle qualité",
      "industrie",
      3,
      "Raccordement au bras de mesure.",
      T("industrie", 3),
    ],
    [
      4,
      9,
      2,
      "maintenance",
      "Vérification onduleurs",
      "mairie",
      1,
      "Test d'autonomie et remplacement batteries si besoin.",
    ],
    [
      5,
      14,
      1,
      "presentation",
      "Point projet remplacement pare-feu",
      "industrie",
      -1,
      "Présentation de l'étude.",
      T("industrie", 2),
    ],
    [
      6,
      9,
      3,
      "maintenance_preventive",
      "Maintenance trimestrielle",
      "transports",
      0,
      "Serveurs, sauvegardes, pare-feu.",
    ],
    [
      8,
      9,
      2,
      "intervention",
      "Ajout borne Wi-Fi 2e étage",
      "hotel",
      2,
      "Pose et configuration de la borne AP-2E-bis.",
    ],
    [
      10,
      10,
      2,
      "maintenance_preventive",
      "Maintenance trimestrielle",
      "cabinet",
      1,
      "Contrôle des mises à jour et sauvegardes.",
    ],
    [
      13,
      9,
      4,
      "integration_monitoring",
      "Intégration supervision mairie",
      "mairie",
      3,
      "Mise en supervision des switchs et onduleurs.",
    ],
    [
      16,
      14,
      2,
      "presentation",
      "Revue annuelle de contrat",
      "boulangerie",
      -1,
      "Bilan 2026 et budget 2027.",
    ],
  ];
  for (const [off, h, dur, type, title, ck, techIdx, description, ticketId] of PLAN) {
    const start = workDay(off, Math.floor(h), (h % 1) * 60);
    const end = new Date(start.getTime() + dur * HOUR);
    const tech = techIdx < 0 ? admin.id : techIds[techIdx];
    const eqForClient = equipmentByClient[ck] || [];
    const eq =
      type.startsWith("maintenance") || type === "mise_a_jour"
        ? eqForClient.find((e) =>
            ["servers", "firewall", "alimentation", "stockage"].includes(e.family),
          )
        : null;
    ev.push([
      title,
      type,
      utcNaive(start),
      utcNaive(end),
      description,
      C[ck],
      eq ? String(eq.id) : null,
      admin.id,
      tech,
      ticketId || null,
    ]);
  }
  // Congés et astreintes
  ev.push([
    "Congés Manon",
    "conge",
    utcNaive(workDay(9, 0)),
    utcNaive(new Date(workDay(13, 23, 59))),
    "Congés de fin d'année",
    null,
    null,
    admin.id,
    techIds[1],
    null,
  ]);
  ev.push([
    "Congés Nathan",
    "conge",
    utcNaive(workDay(-15, 0)),
    utcNaive(new Date(workDay(-13, 23, 59))),
    null,
    null,
    null,
    admin.id,
    techIds[2],
    null,
  ]);
  ev.push([
    "Formation Fortinet NSE4",
    "other",
    utcNaive(workDay(4, 9)),
    utcNaive(workDay(4, 17)),
    "Formation en ligne",
    null,
    null,
    admin.id,
    techIds[0],
    null,
  ]);
  for (const e of ev) {
    await client.query(
      `INSERT INTO v_b_events (title, type, start, "end", description, client_id, equipment_id, user_id, assigned_user_id, ticket_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      e,
    );
  }

  console.log(
    `Créé : ${DEMO_CLIENTS.length} entreprises, ${Object.values(contactIds).flat().length} contacts, ${PRESTATAIRES.length} prestataires, ${techIds.length} techniciens, ${equipmentCount} équipements/services, ${TICKETS.length} tickets, ${ev.length} événements.`,
  );
}

async function main() {
  const host = String(
    process.env.DB_HOST ||
      process.env.PGHOST ||
      new URL(process.env.DATABASE_URL || "postgres://localhost").hostname ||
      "localhost",
  ).toLowerCase();
  if (!["localhost", "127.0.0.1", "::1", "db", "postgres"].includes(host)) {
    throw new Error(`Base non locale (${host}) : refus.`);
  }
  const args = new Set(process.argv.slice(2));
  await initDBConnection();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = (
      await client.query(
        `SELECT count(*)::int n FROM v_b_clients WHERE client_number LIKE 'DEMO-%'`,
      )
    ).rows[0].n;
    if (args.has("--reset") || args.has("--purge")) await purge(client);
    else if (existing)
      throw new Error("Données de démo déjà présentes : relancez avec --reset pour les recréer.");
    if (!args.has("--purge")) await seedAll(client);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

main()
  .catch((err) => {
    console.error(err?.stack || err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => closeDBConnections());
