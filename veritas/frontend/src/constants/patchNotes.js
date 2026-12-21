/**
 * Changelog affiché dans Compte → Patch notes.
 * À chaque commit+push : bump package.json (root/frontend/backend) + ajouter une entrée ici.
 * Les notes sont rédigées en français (UI de page traduite via i18n).
 */
export const PATCH_NOTES = [
  {
    version: "2.1.85",
    date: "2026-12-21",
    highlights: [
      "Mode TV du centre de supervision en Liquid Glass : il reprend le fond d'écran coloré du thème. Il était transparent : la page se voyait au travers et, en plein écran, le texte sombre se retrouvait sur fond noir, presque illisible. L'en-tête de son tableau floute aussi les lignes qui défilent dessous.",
      "En-têtes de tableau plus discrets en Liquid Glass (centre de supervision et partout ailleurs) : un voile léger au lieu d'une bande blanche, ou sombre, en travers du verre. Ils floutent toujours les lignes qui passent dessous.",
    ],
  },
  {
    version: "2.1.84",
    date: "2026-12-21",
    highlights: [
      "Thème Liquid Glass : ce qui reste fixé pendant le défilement (en-tête du volet des tâches d'une prestation, colonne Actions des tableaux, barres d'onglets) est désormais en verre dépoli. On n'y lit plus ce qui passe dessous, seulement sa couleur floutée.",
      "Fiches entreprise et matériel en Liquid Glass : plus de grand rectangle plus blanc au bord net dans la zone de contenu, la navigation et le contenu partagent le même verre. Les sous-sections (Familles, Supervision…) ne sont plus encadrées comme des cartes vides, et les tuiles de la colonne de droite (Supervision, Agent RMM…) passent du gris plein au verre.",
      "Les listes déroulantes ouvertes dans une fenêtre (choix de l'entreprise dans « Nouveau projet »…) floutent de nouveau ce qui est derrière elles : le formulaire ne se lit plus à travers. L'en-tête de la colonne Actions des tableaux de la fiche entreprise ne passe plus sous les autres en-têtes au défilement horizontal.",
    ],
  },
  {
    version: "2.1.83",
    date: "2026-12-21",
    highlights: [
      "Thème Liquid Glass : les fenêtres, menus, listes déroulantes et notifications ont maintenant l'effet loupe du verre d'iOS. Leur bord bombé grossit et courbe ce qui est derrière, avec une légère frange de couleur, et le centre reste dépoli ; derrière une fenêtre, la page n'est plus floutée mais simplement teintée. Effet rendu par Chrome et Edge ; les autres navigateurs gardent le verre flouté.",
      "Corrections du thème Liquid Glass : les blocs posés à plat dans une carte (Préférences, Compte) ne sont plus dessinés comme des cartes sans marge, et la barre de progression des notifications reste à l'intérieur du verre au lieu de dépasser des coins arrondis.",
    ],
  },
  {
    version: "2.1.82",
    date: "2026-12-21",
    highlights: [
      "Thème Liquid Glass repris pour être vraiment transparent, en clair comme en sombre : un fond d'écran bien plus coloré, et des cartes, panneaux, champs et une barre latérale en verre presque transparent, à travers lequel on le voit. Le verre se lit à son rebord : liseré clair, reflet en haut et ombre douce.",
      "Plus de voile blanc (ou gris en sombre) qui s'empile : le fond des pages est transparent, et ce qui est posé dans une carte prend un verre plus léger. Les en-têtes de tableau floutent les lignes qui défilent dessous, comme les menus, les fenêtres et la barre du haut sur mobile.",
    ],
  },
  {
    version: "2.1.81",
    date: "2026-12-21",
    highlights: [
      "Fiche de prestation réagencée : le volet des tâches prend désormais la plus grande part de la largeur et la discussion se resserre au centre. Sur un grand écran, les tâches s'affichent en grille sur plusieurs colonnes (le glisser-déposer suit la grille) : une prestation d'une dizaine de tâches tient d'un coup d'œil.",
      "Un séparateur entre la discussion et les tâches permet d'élargir ou de réduire le volet des tâches à la souris (ou aux flèches du clavier). La largeur choisie est gardée ; un double-clic revient à la répartition par défaut. Sur un petit écran, la fiche s'empile comme celle d'un ticket de support.",
    ],
  },
  {
    version: "2.1.80",
    date: "2026-12-21",
    highlights: [
      "Fiche projet allégée : quatre onglets au lieu de six. Le temps et le budget passent dans une colonne à côté du plan d'action, l'onglet Tickets disparaît (la colonne de droite liste tous les tickets liés, avec « Lier un ticket » pour en rattacher un de l'entreprise et un bouton pour en détacher un), et l'onglet Documents ne garde que le coffre du projet.",
      "Nouveau fil du projet, à la place de Communication : l'équipe y poste des informations comme dans un chat, liées à une tâche du plan d'action ou non (Ctrl + Entrée pour publier). Les échanges consignés et les e-mails au client sont dans le même fil, jour par jour, avec des filtres par type et par tâche ; « Écrire au client » et « Consigner un échange » s'ouvrent en fenêtre. Les anciennes notes internes de chaque projet deviennent la première information de son fil.",
      "Le bouton « Rapport » ouvre une fenêtre : inclure ou non le temps et le budget, puis télécharger le PDF ou le publier dans le coffre (visible ou non sur le portail client).",
      "Chaque projet peut avoir une icône, une couleur et une catégorie libre (Modifier › Apparence). Dans la liste des projets, chaque ligne affiche son icône et sa couleur, et l'on peut filtrer par couleur ou par catégorie et regrouper par catégorie, couleur, entreprise ou statut (groupes repliables).",
    ],
  },
  {
    version: "2.1.79",
    date: "2026-12-20",
    highlights: [
      "Nouveau thème Liquid Glass, en clair et en sombre (Mon profil › Préférences › Thème) : un fond d'écran en dégradé pastel ou de nuit, et par-dessus une barre latérale, des cartes et des panneaux en verre translucide, avec un bord lumineux, des coins très arrondis et des boutons en pilule. Police système d'Apple sur Mac et iPhone, Segoe UI ailleurs.",
      "Les menus, listes déroulantes, infobulles et notifications passent en verre dépoli (le contenu derrière est flouté), et la page se floute derrière les fenêtres. Les tableaux et zones de saisie restent presque opaques pour garder un texte bien lisible.",
    ],
  },
  {
    version: "2.1.78",
    date: "2026-12-19",
    highlights: [
      "Community et Pro : trois fonctions passent en Veritas Pro, l'IA (priorité et réponse proposées, runbooks, briefings), les déploiements de correctifs Windows et le rapport d'entreprise PDF. Les vulnérabilités et les mises à jour en attente de chaque poste restent visibles en Community. Les limites Community deviennent 3 utilisateurs, 50 entreprises et 150 contacts ; 25 postes RMM, 3 comptes portail, 3 sites par entreprise, 3 modèles et 3 macros ne changent pas.",
      "Les fonctions Pro restent dans Pro : en Community, plus aucun ticket de prestation (même via un formulaire, le portail ou une action groupée), plus de SLA ni de crédits de support, plus de documents ni d'identifiants partagés sur le portail, plus de données Microsoft 365 ni de campagnes MFA, et les règles d'alerte et les sons personnalisés se règlent en Pro. Changer le rôle d'un compte portail en compte interne compte désormais dans la limite d'utilisateurs.",
      "Chaque verrou Pro ouvre la présentation Veritas Pro dans votre langue (badge Pro sur les entrées de menu concernées), y compris sur la page Correctifs, dans le centre de supervision et dans la page « Veritas Pro », qui était restée en anglais. Les présentations en français disent enfin « depuis » et non « since ».",
      "Restent en Community, comme le prévoit la matrice des éditions : les webhooks Teams et HTTP (connecteurs de notification et action de macro « Message Teams »), l'annuaire des prestataires et le journal de la fiche entreprise.",
    ],
  },
  {
    version: "2.1.77",
    date: "2026-12-18",
    highlights: [
      "Tenants Microsoft 365 › Utilisateurs : la colonne Fonction dit enfin qui administre quoi. Au lieu d'un simple « Administrateur », chaque admin porte une pastille à icône par domaine : Exchange, SharePoint, Teams, Intune, Utilisateurs, Support, Facturation, Licences, Sécurité, Accès conditionnel, Synchro AD, Power Platform, Lecture seule… L'admin général ressort en orange avec sa couronne, le nom exact du rôle Microsoft s'affiche au survol, et au-delà de trois domaines un « +N » liste les autres.",
      "Trier sur Fonction range les admins du rôle le plus large (admin général) au plus étroit, et la recherche trouve aussi ces libellés (« facturation », « teams »…). Les mêmes icônes accompagnent les rôles dans le volet d'un compte et dans le tableau des comptes à privilèges de l'onglet Sécurité.",
    ],
  },
  {
    version: "2.1.76",
    date: "2026-12-18",
    highlights: [
      "Tickets prestation : les boutons PDF et CSV du volet des tâches laissent place à un seul bouton « Exporter », qui ouvre une fenêtre pour choisir le format (PDF mis en page ou CSV), la période (toute la demande, ce mois-ci, mois dernier ou des dates au choix, d'après la plage de chaque tâche, avec en option les tâches sans plage), le statut (terminées ou à faire) et les assignés. Les tâches retenues s'affichent avec leur numéro, et chacune se décoche à la main.",
      "Le PDF se compose à la demande : statistiques, détail de chaque tâche et informations internes (documents joints, événement planning, auteur), à décocher pour un rapport destiné au client. Les statistiques ne portent que sur les tâches exportées, chaque tâche garde son numéro d'origine, la période s'affiche dans l'en-tête et dans le nom du fichier, et un export partiel le signale dans le résumé. Le format et le contenu choisis sont retrouvés à l'export suivant.",
    ],
  },
  {
    version: "2.1.75",
    date: "2026-12-18",
    highlights: [
      "Centre de supervision : quand un client est en panne (site coupé, réseau ou électricité tombés), ses alertes ne noient plus la file. Dès qu'une entreprise occupe trois lignes ou plus, elle passe sur une seule ligne avec son nombre d'équipements et d'alertes, sa pire sévérité, l'alerte la plus ancienne et l'intervenant. Un clic la déplie sur ses équipements. Quand ses alertes se résolvent, ses lignes reprennent leur place.",
      "Cette ligne désigne la cause probable de la panne : l'équipement réseau tombé le plus en amont (accès Internet, routeur, firewall, switch, borne Wi-Fi), ou le seul hôte hors ligne quand Checkmk signale les autres injoignables derrière lui, comme un hyperviseur et ses machines virtuelles. La cause s'affiche en tête des équipements dépliés. Sans indice suffisant, la ligne indique seulement combien d'hôtes sont hors ligne et injoignables.",
      "Le regroupement se coupe dans le menu « … » du centre (« Regrouper par entreprise », mémorisé par utilisateur) et ne s'applique pas pendant une recherche. Il vaut aussi pour le mode TV.",
    ],
  },
  {
    version: "2.1.74",
    date: "2026-12-17",
    highlights: [
      "Tickets prestation plus simples : fini les trois onglets Formulaire / Tâches / Discussion. La fiche se lit comme un ticket support : la discussion au centre, la demande (le formulaire) en carte repliable au-dessus, résumée sur une ligne et dépliée d'office tant que personne n'a encore écrit, et les tâches toujours visibles dans le volet de droite (filtres, actions de masse, ajout), suivies de leurs statistiques et des exports PDF et CSV.",
      "Projets › Communication : « Consigner un échange » garde la trace de ce qui s'est passé hors Veritas (appel, réunion, visio, e-mail envoyé d'une autre boîte, message…). Type, sens (entrant ou sortant), date et heure, interlocuteurs (contacts de l'entreprise à un clic), tâche concernée, objet et compte rendu : l'échange rejoint l'historique du projet, à côté des e-mails envoyés, marqué « Saisi à la main », et reste modifiable ou supprimable.",
      "Les boutons d'action ont partout le style de la fiche entreprise : fiches contact, prestataire, projet, matériel, ticket support et ticket prestation affichent quelques actions nommées et un menu « Plus » classé par thème, chaque action expliquée, la suppression en rouge ; sur les tickets, la colonne d'icônes de droite laisse place à cette barre en haut du volet. Le centre de supervision (menu « … » en sections Alertes et Page, synchronisation, mode TV, son, panneau d'alerte avec Ticket, Pause et Historique), les barres d'outils d'une vingtaine de listes et les boutons de synchronisation et d'actualisation suivent le même style.",
      "Fenêtre de création et de modification des vues (tickets support et prestation) : chaque règle de filtrage affiche son champ, son opérateur et sa valeur sur toute la largeur, sans texte coupé ; les groupes sont des blocs imbriqués avec leurs propres boutons d'ajout, et les règles se réordonnent toujours par glisser-déposer.",
    ],
  },
  {
    version: "2.1.73",
    date: "2026-12-17",
    highlights: [
      "Notifications entièrement revues : elles arrivent en direct, sans attendre, avec si vous le souhaitez une petite fenêtre à l'écran, un son et une notification du système quand Veritas est en arrière-plan (Mon profil › Notifications, avec un bouton pour envoyer une notification de test).",
      "La cloche est plus claire : vues Non lues, Toutes et Archivées, notifications rangées par jour et rédigées dans votre langue (qui a fait quoi, sur quel ticket), marquer comme lu ou non lu, archiver ou restaurer d'un clic, « Archiver les lues ». Un clic ouvre le ticket, la prestation, le planning ou la supervision.",
      "Un ticket sans assigné prévient maintenant toute l'équipe support (nouveau ticket, réponse du client). Les messages des conversations annexes, les interventions planifiées et les tournées publiées arrivent aussi dans la cloche ; les choix « mentions » et « alertes de supervision » de votre profil sont bien retenus.",
      "Administration › Notifications › Centre de notifications : un seul endroit pour choisir ce que la cloche annonce et à qui (assignés, observateurs, toute l'équipe quand personne n'est assigné, notes internes ignorées), enregistré automatiquement. Activée par défaut là où elle n'avait jamais été réglée. Les modèles d'e-mails gardent leurs propres destinataires.",
    ],
  },
  {
    version: "2.1.72",
    date: "2026-12-17",
    highlights: [
      "Planning › Tournée plus simple à prendre en main : une aide en trois étapes (ajouter les arrêts, les ordonner et ajuster, publier) qu'on peut masquer, une tournée vide qui liste les façons d'ajouter un arrêt, la colonne « À planifier » repliable, le départ et la fin de journée modifiables directement sur la frise, et un message clair une fois la tournée publiée.",
      "Un lien vers une page Veritas prévu pour s'ouvrir dans un nouvel onglet du navigateur ouvre désormais un onglet Veritas : au premier plan sur un clic, en arrière-plan sur un clic molette. Ctrl, Cmd ou Maj+clic gardent l'onglet ou la fenêtre du navigateur. Depuis une tournée non enregistrée, un ticket s'ouvre en arrière-plan pour ne pas perdre les modifications.",
    ],
  },
  {
    version: "2.1.71",
    date: "2026-12-17",
    highlights: [
      "Fiche entreprise : la rangée d'icônes d'action laisse place à une barre plus lisible. Les actions courantes restent à un clic, avec leur nom : Ticket, Planifier, Modifier. « Plus » ouvre un menu classé en Suivi et alertes, Portail client et Documents, où chaque action est expliquée en une ligne : suivre l'entreprise, mettre ses alertes en sourdine, client prioritaire (avec l'état actif ou prévu), inviter sur le portail, personnaliser le portail, rapport d'entreprise et dossier de réversibilité.",
      "Le squelette de chargement de la fiche et le guide de la page suivent cette nouvelle barre ; libellés en 5 langues.",
    ],
  },
  {
    version: "2.1.70",
    date: "2026-12-17",
    highlights: [
      "Recherche globale (Ctrl+K et page « + » de la barre d'onglets) : un ticket se retrouve par son numéro, écrit « 16 », « #16 », « n° 16 » ou « ticket 16 », support comme prestation. Le ticket portant exactement ce numéro passe en tête de la liste, avant les entreprises et les contacts, déjà sélectionné : Entrée l'ouvre directement. Un seul chiffre suffit (« 9 » cherche le ticket n° 9) ; auparavant « #16 » ne trouvait rien et « 16 » noyait le ticket parmi les numéros 116, 160 et les téléphones.",
    ],
  },
  {
    version: "2.1.69",
    date: "2026-12-17",
    highlights: [
      "Page Campagnes remise au gabarit des autres listes, comme Projets : plus de bandeau de titre, une rangée de six compteurs (en cours, en préparation, terminées, taux moyen, comptes à protéger, administrateurs sans MFA), puis un seul cadre avec la recherche, des pastilles de statut avec leur nombre (En cours, En pause, En préparation, Terminée, Échéance dépassée ; un second clic revient à toute la liste) et le bouton + pour une nouvelle campagne. Les compteurs En cours, En préparation et Terminées filtrent aussi la liste.",
      "Tableau des campagnes au rendu des tableaux Projets et Cybersécurité, avec tri par colonne et pagination : barre de progression teintée selon l'objectif avec son repère, comptes protégés, échéance (dépassée en rouge, proche en orange) et dernier relevé. Sans aucune campagne, la liste rappelle les cinq étapes d'une campagne sous le bouton de création.",
      "Fenêtre de création et de modification d'un projet découpée en sections, comme les fenêtres d'ajout d'entreprise ou de matériel : Général (entreprise, nom, statut, description), Planning (chef de projet, dates), Budget (heures, montant) et Portail client (visibilité, plan d'action par défaut). Une coche marque les sections remplies ; un champ obligatoire manquant ou des dates inversées ramènent sur la bonne section.",
    ],
  },
  {
    version: "2.1.68",
    date: "2026-12-17",
    highlights: [
      "Page Matériel remise au style de la page Cybersécurité : un seul cadre, avec à gauche la liste des familles de matériel (Internet, Firewall, Serveurs, Ordinateurs…) et le nombre de périphériques de chacune. Un clic affiche une famille ; « Toutes les familles » revient à la liste complète. Une famille vidée par les filtres en cours reste dans la colonne, grisée.",
      "Au-dessus du tableau, la recherche puis des pastilles comme sur Cybersécurité : Actifs et Inactifs avec leur nombre, Entreprises et Tags qui ouvrent une liste à cocher avec recherche, et « Réinitialiser » dès qu'un de ces filtres est actif. Le tableau prend le même rendu que celui de Cybersécurité. Sur petit écran, les familles passent en rangée d'onglets et les pastilles sous la recherche.",
      "Le bouton Actualiser de la page Matériel recharge désormais vraiment l'inventaire (il relisait la copie gardée moins de 5 minutes).",
    ],
  },
  {
    version: "2.1.67",
    date: "2026-12-17",
    highlights: [
      "Nouvel onglet Cybersécurité › Correctifs : les vulnérabilités Windows de vos postes et serveurs suivis par l'agent RMM. Veritas récupère chaque jour les bulletins de sécurité mensuels de Microsoft (12 derniers mois) et la liste de la CISA des failles réellement exploitées, puis les compare à la version exacte de Windows de chaque machine (build et révision). Compteurs en tête : postes à jour, vulnérables, exposés à une faille exploitée, sur une version que Microsoft ne corrige plus, ou dont la version est inconnue.",
      "Vue Périphériques : pour chaque machine, le nombre de CVE manquantes (dont exploitées et critiques), la mise à jour cumulative à installer, les mises à jour en attente et le dernier scan. Un clic ouvre la liste de ses vulnérabilités avec gravité, score CVSS, date, KB correctif et lien vers la fiche Microsoft. Vue Vulnérabilités : les CVE présentes sur le parc, filtrables (exploitées, critiques), avec le nombre de machines exposées.",
      "Déploiements : choisissez les machines (ou « tous les vulnérables »), le contenu (mises à jour de sécurité, toutes les mises à jour hors pilotes et mises à niveau, ou des KB précis), le départ (maintenant ou à une date), un groupe pilote facultatif avec délai avant la 2e vague et arrêt si un pilote échoue, le délai d'attente des machines éteintes et le redémarrage (jamais, juste après si nécessaire avec préavis de 5 minutes, ou à une heure fixe). Le suivi montre l'état de chaque machine (installé, déjà à jour, échec, hors ligne…), avec annulation, reprise après une pause et relance des échecs. Lecture pour les utilisateurs de la page Cybersécurité ; lancer un déploiement demande le droit « Actions à distance » du RMM. Agent 1.2.0 minimum, 1.3.0 pour des KB précis.",
    ],
  },
  {
    version: "2.1.66",
    date: "2026-12-17",
    highlights: [
      "Fiche › RMM › Actions › Logiciels : l'installation d'un logiciel trouvé par la recherche fonctionne. La console envoyait à l'agent la clé de la ligne du tableau au lieu de l'identifiant du paquet, et winget répondait qu'aucun paquet ne correspondait (code -1978335212). Les identifiants que winget coupe dans ses résultats (terminés par « … ») ne sont plus proposés.",
      "La désinstallation depuis la liste des logiciels installés accepte le nom affiché par Windows, parenthèses comprises (« 7-Zip 24.08 (x64) »), au lieu de répondre « Invalid package id ». Avec l'agent 1.3.0, quand winget ne connaît pas le programme, l'agent passe par la désinstallation inscrite dans le registre : programmes installés pour un seul utilisateur compris, MSI et Inno Setup sans fenêtre, et la bonne version quand plusieurs portent le même nom.",
      "Installation et désinstallation se suivent pas à pas : envoi, préparation, téléchargement (avec le pourcentage et la taille quand winget les donne), puis installation ou désinstallation. En cas d'échec, l'étape en cause passe en rouge avec la raison en clair (paquet introuvable, aucun installeur pour cette machine, application ouverte, redémarrage nécessaire, pas de désinstallation silencieuse…) et le code winget s'affiche en hexadécimal (0x8A150014) ; après un succès, une note signale un logiciel déjà installé ou un redémarrage à faire. Ces étapes et ces raisons demandent l'agent 1.3.0 ; avec un agent plus ancien, l'installation fonctionne sans ce détail.",
    ],
  },
  {
    version: "2.1.65",
    date: "2026-12-17",
    highlights: [
      "Agent RMM 1.3.0 : les mises à jour Windows remontées sont fiables. L'agent les cherche lui-même toutes les 12 h (réglable dans Administration › RMM › Paramètres), après un redémarrage et après une installation, sans attendre une synchronisation complète. Pour chaque mise à jour en attente, il donne le KB, le type (sécurité, critique, cumulative, pilote…), la gravité Microsoft, les CVE corrigées et la date de publication. Les pilotes, mises à jour facultatives, mises à niveau et définitions antivirus sont comptés à part.",
      "Un poste n'est plus déclaré « À jour » quand on ne le sait pas. Sans scan Windows Update réussi depuis 72 h, il apparaît « Statut inconnu, dernier scan il y a N j » sur sa fiche, dans le parc et sur le portail client. Une ancienne erreur de scan ne reste plus affichée après un scan réussi, et l'alerte « Mises à jour en attente » compte enfin les mises à jour (elle valait toujours 1).",
      "Fiche › RMM › Actions › Mises à jour : liste détaillée à cocher avec « Installer la sélection » (agent 1.3.0 ou plus), état de Windows Update sur le poste (WSUS, Microsoft Update, pause, services désactivés, code d'erreur expliqué), pilotes et facultatives, et historique Windows Update avec les échecs.",
      "Supervision : quatre nouvelles alertes pour les postes et les serveurs suivis par l'agent : correctif de sécurité non installé 30 jours après sa publication, scan Windows Update en échec, redémarrage en attente, installation échouée (les deux dernières sont désactivées par défaut). « Agent hors ligne » et « Mises à jour en attente » s'appliquent aussi aux serveurs ; un serveur déjà suivi par Checkmk n'est pas signalé hors ligne par l'agent.",
    ],
  },
  {
    version: "2.1.64",
    date: "2026-12-17",
    highlights: [
      "Administration › Journal des modifications : chaque création, modification et suppression faite dans Veritas est notée — par qui (et qui agissait à sa place s'il était connecté en tant qu'un autre utilisateur), quand, d'où (agent, portail client, webhook, collecte mail, supervision) et sur quelle entreprise, avec les valeurs avant / après des seuls champs changés. Les mots de passe, clés et jetons n'y apparaissent jamais.",
      "Journal des modifications : recherche et filtres (période, utilisateur, type d'élément, action, origine), détail d'une entrée avec les autres changements de la même action, historique complet d'un élément ou d'une entreprise en un clic, export CSV et durée de conservation réglable (1 an par défaut). Accès par le nouveau droit « Journal des modifications » des profils, en Community comme en Pro.",
    ],
  },
  {
    version: "2.1.63",
    date: "2026-12-17",
    highlights: [
      "Centre de supervision : un périphérique supprimé ne laisse plus d'alerte ouverte derrière lui. Ses alertes (Checkmk, échéances, Proxmox, virtualisation) se ferment au moment de la suppression, et celles laissées par une ancienne suppression se ferment d'elles-mêmes dans la minute ; dans l'historique, son nom n'est plus un lien vers une fiche vide.",
      "Centre de supervision : les administrateurs peuvent clore à la main une alerte qu'aucun outil ne fermera plus (« Clore l'alerte » dans le volet de l'alerte, après confirmation). La fermeture est notée à leur nom ; si l'outil signale toujours le problème, l'alerte revient d'elle-même à la synchro suivante.",
    ],
  },
  {
    version: "2.1.62",
    date: "2026-12-17",
    highlights: [
      "Administration › Collaborateurs : la colonne « Dernière connexion » se remplit pour les agents. Jusqu'ici, seule la connexion des contacts du portail client était enregistrée, et les agents restaient à « - ». La date est posée à chaque connexion réussie (après le code MFA quand il est activé) ; ni « se connecter en tant que », ni le renouvellement automatique de la session ne comptent. Les connexions passées n'ayant jamais été gardées, chaque agent garde « - » jusqu'à sa prochaine connexion. La date apparaît aussi dans « Mon compte ».",
    ],
  },
  {
    version: "2.1.61",
    date: "2026-12-17",
    highlights: [
      "Centre de supervision : les alertes « Veritas Inventaire » (batterie à remplacer, garantie ou licence de maintenance qui expire) gardent leur date de début. La colonne « Depuis » affichait toujours quelques minutes, car chaque vérification de l'inventaire, au plus une fois par minute, la remettait à l'heure courante. Une alerte encore active garde le début de son épisode ; une nouvelle ou une rouverte part de maintenant. Les dates déjà faussées sont rétablies d'elles-mêmes, d'après l'ouverture enregistrée dans l'historique de l'alerte.",
    ],
  },
  {
    version: "2.1.60",
    date: "2026-12-17",
    highlights: [
      "Campagnes MFA › Communication : les messages envoyés s'affichent à droite en cartes, du plus ancien au plus récent (date, canal, objet, début du texte, destinataires). Un clic ouvre le message entier avec ses destinataires, son auteur et son modèle ; « Copier » reprend l'objet et le texte.",
      "« Ajouter » garde la trace d'une communication faite hors de Veritas — e-mail envoyé depuis la messagerie du client, message Teams, réunion, appel, courrier ou affichage — avec sa date, ses destinataires, son objet et son texte ; « Reprendre le message en cours de rédaction » y copie le brouillon de gauche. Elle se place à sa date dans les cartes, le journal et le rapport de la campagne, et peut être modifiée ou supprimée. Les messages envoyés par Veritas, eux, ne se modifient ni ne se suppriment.",
      "Les messages envoyés depuis Veritas conservent désormais leur texte (pas les adresses des destinataires). Pour les messages plus anciens, seul l'objet avait été gardé, ce que leur fenêtre indique.",
    ],
  },
  {
    version: "2.1.59",
    date: "2026-12-16",
    highlights: [
      "Administration › Licence Pro refaite sur toute la largeur : la licence (client, utilisateurs actifs sur le nombre prévu avec une jauge, expiration, facturation), la clé avec « Changer de clé » et l'import d'une activation hors ligne en vrais boutons, la vérification (dernière, prochaine, mode en ligne ou hors ligne, identifiant de l'instance) et, à droite, l'abonnement et l'assistance avec une courte explication pour chaque lien.",
    ],
  },
  {
    version: "2.1.58",
    date: "2026-12-16",
    highlights: [
      "Licence Veritas Pro : chaque instance interroge le serveur de licences toutes les 15 minutes au lieu de toutes les 5 secondes pendant l'utilisation. Les requêtes lisent la réponse déjà reçue et n'attendent plus le serveur ; un contrôle resté sans réponse (réseau, délai dépassé) est retenté au bout d'une minute.",
      "Administration › Licence Pro : la page relit la licence à l'ouverture (si la dernière réponse a plus d'une minute) et « Revérifier » l'applique aussitôt ; le pied de page indique le rythme, par exemple « Vérif. 16/12/2026 22:10 · automatique toutes les 15 min ». Avant de refuser un utilisateur au-delà de l'abonnement, la licence est relue, pour qu'une augmentation récente soit prise en compte sans attendre.",
      "Une suspension ou une révocation faite sur le serveur de licences s'applique désormais dans les 15 minutes. Le rythme se règle avec LICENSE_REFRESH_MS (l'ancien LICENSE_CACHE_MS reste lu, 0 vérifie à chaque requête Pro).",
    ],
  },
  {
    version: "2.1.57",
    date: "2026-12-16",
    highlights: [
      "Veritas Pro se compte désormais en utilisateurs : Administration › Utilisateurs, Licence Pro, assistant de démarrage et messages de limite parlent d'« utilisateurs » (les comptes internes actifs, hors contacts du portail). Community : 5 utilisateurs ; Pro : le nombre d'utilisateurs de l'abonnement, 5 au minimum, avec des postes RMM illimités. Les messages de limite s'affichent dans la langue de l'interface, à la création comme à la réactivation d'un compte.",
      "Édition Community : les intégrations vendues avec Veritas Pro — Checkmk, UniFi, Proxmox, Hyper-V, AWS, Azure, HYCU, Microsoft 365 et WhatsApp — sont fermées sur le serveur, synchronisations automatiques et webhooks compris. L'IA, Bitdefender, Mailinblack et OVHcloud restent gratuits, tout comme la collecte d'e-mails.",
      "Édition Community : les écrans ne sollicitent plus ces intégrations et n'affichent plus d'erreur — onglet Microsoft 365 de Cloud & services marqué Pro, courbes Checkmk et « Rafraîchir le statut » retirés du centre de supervision, boutons de mapping Checkmk et HYCU et synchronisation des sauvegardes masqués.",
      "Administration › RMM : les agents Linux et macOS sont indiqués « En préparation », avec un avertissement dans leurs instructions : ils sont écrits mais ni publiés ni testés sur de vraies machines. Seul l'agent Windows est livré aujourd'hui.",
    ],
  },
  {
    version: "2.1.56",
    date: "2026-12-16",
    highlights: [
      "Centre de supervision : les icônes d'action de chaque alerte sont alignées d'une ligne à l'autre — suivi (ou « Créer un suivi ») tout à droite, ticket ou projet lié juste à gauche, « Rafraîchir le statut » plus à gauche ; une place vide reste quand un bouton manque. La colonne est un peu plus large et ne recouvre plus le nom de l'intervenant.",
      "Fiche périphérique › Supervision : quand l'équipement est relié à un hôte Checkmk qui ne renvoie rien, le panneau nomme l'hôte, signale qu'il a peut-être été renommé ou supprimé dans Checkmk, et propose « Modifier le mapping » et « Réessayer » au lieu d'un simple « Aucune donnée ».",
      "Accueil : avec un thème autre que Classique (Solarized, Arrakis, Nord…), la zone sous les tickets n'est plus blanche, les compteurs prennent la couleur secondaire du thème et le bloc « Mes tickets » a le même contour que « Mes événements » et « Fil tech ».",
    ],
  },
  {
    version: "2.1.55",
    date: "2026-12-16",
    highlights: [
      "Administration › Prestations › Temps de travail : nouvel onglet pour régler la journée type jour par jour (ex. 8 h du lundi au jeudi, 7 h le vendredi), avec raccourcis 39 h / 35 h et exemples de calcul. Il remplace le champ « Heures travaillées / semaine » de la page SLA, dont la valeur sert de point de départ tant que rien n'est enregistré.",
      "Tickets prestation : les durées des tâches sont données en heures, et les jours sont calculés avec la journée du jour concerné — 7 h un vendredi font 1 j, 7 h un lundi 0,88 j. Une tâche sur plusieurs jours avec un horaire (08:00 → 17:00) compte chaque jour sa plage, pauses déduites, sans dépasser sa journée ; les jours non travaillés sont ignorés. Statistiques, rapport PDF et export CSV (nouvelle colonne worked_days) suivent le même calcul.",
      "Tickets prestation › Tâches : cartes plus lisibles — statut par une barre de couleur et une coche, « En retard » seulement quand c'est le cas, une ligne d'infos (horaire, heures et jours, pause, assigné, crédits, périphérique, documents) sans étiquettes vides, création et modification regroupées en une ligne discrète ; Modifier et Supprimer restent en haut à droite.",
      "Tickets prestation › Tâches : filtres Toutes / À faire / Terminées / Sans crédit, et cases à cocher pour les actions de masse — marquer faites ou à faire, assigner (remplacer ou ajouter un intervenant), décompter des crédits (nombre par tâche, pack au choix ou packs dans l'ordre, option « seulement les tâches sans crédit », blocage si le solde ne suffit pas), rembourser les crédits des tâches et supprimer.",
    ],
  },
  {
    version: "2.1.54",
    date: "2026-12-16",
    highlights: [
      "Centre de supervision : « Créer un ticket » revient dans les actions d'une alerte sans ticket et dans la fenêtre « Suivi ». Il ouvre une fenêtre à trois blocs — Ticket de support, Ticket de prestation ou Projet — limitée à ceux que vous avez le droit de créer (prestations et projets : édition Pro).",
      "Le formulaire choisi arrive prérempli avec l'entreprise, le périphérique, un titre « périphérique — service » et le détail de l'alerte (message de la supervision, heure de levée). En prestation, ce détail est ajouté en note interne au ticket créé ; un projet se crée dans sa fenêtre habituelle, entreprise verrouillée.",
      "Une fois créé, le ticket ou le projet est relié à l'alerte (depuis un suivi : à toutes ses alertes actives sans ticket), qui passe en « Ticket lié ». Une alerte reliée à un projet affiche « Projet lié » avec son nom et « Ouvrir le projet » ; le rapport entreprise l'indique en « Projet : nom ».",
    ],
  },
  {
    version: "2.1.53",
    date: "2026-12-16",
    highlights: [
      "Tickets prestation › Tâches : la fenêtre d'ajout ou de modification d'une tâche affiche de nouveau les tuiles « Type d'événement » du planning (Intervention, Présentation, Préventive…) au lieu de boutons gris bruts.",
      "Tickets prestation › Tâches : plus de trait en diagonale sur les cartes (filigrane retiré) ; les cartes, l'avatar et les étiquettes prennent les couleurs du thème choisi.",
      "Tickets prestation › Tâches : les trois boutons à droite de chaque tâche (Fait, Modifier, Supprimer) ont la même taille et la même forme ; la coche passe au vert quand la tâche est faite, Supprimer rougit au survol.",
    ],
  },
  {
    version: "2.1.52",
    date: "2026-12-16",
    highlights: [
      "Centre de supervision : avis « Alerte résolue » quand une alerte de la file revient à la normale — petite carte discrète en bas à droite, flèche verte sortante, avec le périphérique, le service, l'entreprise et l'heure ; elle repart seule. Seulement pour un retour à la normale constaté par la supervision (pas quand un technicien clôt l'alerte), ni pour une entreprise en sourdine ou un doublon rattaché.",
      "Administration › Paramètres des alertes : nouvelle section « Avis « Alerte résolue » » avec aperçu — activé ou non, toutes les alertes ou seulement les critiques, coin de l'écran, animation (glissement, fondu, aucune) et durée d'affichage de 3 à 30 s. Le son reste réglé à la ligne « Alerte résolue ».",
      "« Lancer une alerte test » : l'alerte de démonstration repart maintenant avec l'avis « Alerte résolue » et le son de résolution, pour tout voir sans attendre une vraie alerte.",
      "Centre de supervision : « Rafraîchir le statut » sur une alerte Checkmk (menu de l'alerte, et icône sur la ligne quand les données sont périmées) — relit tout de suite cet équipement dans Checkmk au lieu de toute la flotte. L'alerte se ferme si le service est revenu à la normale ; sinon la raison est dite (équipement non relié, hôte introuvable dans Checkmk, Checkmk injoignable). Réservé au droit « gérer » la supervision.",
      "Badge « Données périmées » : une bulle explique désormais que l'outil de supervision n'a rien envoyé de récent pour cette alerte.",
    ],
  },
  {
    version: "2.1.51",
    date: "2026-12-16",
    highlights: [
      "Fiche entreprise → Cyber & Cloud : les sections Antivirus, Antispam et Tenant Microsoft ont un bouton « Ouvrir la page complète » à côté de l'édition. Il ouvre la page de la solution affichée (antivirus, antispam ou tenant) dans un onglet Veritas ; un clic molette l'ouvre en arrière-plan.",
      "Le bouton n'apparaît que pour une solution reliée à son outil (Bitdefender, Mailinblack, tenant Microsoft configuré) et ne demande pas le droit de gérer les solutions : ouvrir la page, c'est consulter.",
    ],
  },
  {
    version: "2.1.50",
    date: "2026-12-16",
    highlights: [
      "Agent RMM : la mise à jour de l'agent n'échoue plus sur « Package checksum mismatch ». Le serveur annonce toujours l'empreinte du fichier MSI qu'il sert réellement, même si le manifest.json ne correspond pas à ce build ; un fichier remplacé par une copie qui garde sa date d'origine est bien recalculé, et les logs disent d'où vient un échec (empreinte, fichier modifié en route ou paquet changé).",
      "Fiche équipement → Actions à distance remises en page : en-tête en carte comme les autres onglets, Redémarrer / Éteindre à droite, scripts en deux cadres qui défilent chacun avec le bouton Exécuter sous le script choisi, Services et Processus avec un bouton Charger dans l'état vide.",
      "Checkmk : le journal Logs › Synchronisations est de nouveau lisible (les cartes étaient écrasées en simples traits) et la section Temps réel défile jusqu'à « Mise en place dans Checkmk ».",
      "Webhook Checkmk : avertissement clair quand Checkmk n'a jamais appelé Veritas, mise en place réécrite en 5 langues, script de notification en Python (JSON toujours valide, erreurs écrites dans notify.log) et commande curl pour tester depuis le serveur Checkmk ; enregistrer un réglage du webhook n'efface plus le dernier appel reçu.",
    ],
  },
  {
    version: "2.1.49",
    date: "2026-12-16",
    highlights: [
      "Tickets prestation / installation → Tâches : chaque tâche peut recevoir des pauses, avec une heure de début et une heure de fin (fenêtre de la tâche → Planning → « Ajouter une pause »). Le créneau 12 h → 13 h est proposé d'office quand il tombe dans la plage de la tâche ; une pause hors de la plage, inversée ou qui en chevauche une autre est signalée et bloque l'enregistrement.",
      "Les heures des tâches deviennent des heures effectives, pauses déduites : statistiques des tâches (panneau et PDF, avec une ligne « Pauses déduites »), carte de la tâche (« 3 pauses · 1 h 45 min », « 7 h 15 min effectives ») et rapport PDF, qui détaille chaque pause et sa durée.",
      "Export CSV des tâches : trois colonnes ajoutées après end_at — breaks (détail des pauses), break_minutes et worked_minutes.",
    ],
  },
  {
    version: "2.1.48",
    date: "2026-12-16",
    highlights: [
      "Fiche entreprise → « Lien UniFi » : quand l'entreprise était liée à un contrôleur dédié, la longue adresse de ce contrôleur poussait les boutons Dissocier, Annuler et Enregistrer hors de la fenêtre, et l'on ne pouvait pas finaliser le lien. Les boutons restent visibles : l'adresse est coupée en bas de la fenêtre (complète au survol) et passe à la ligne dans l'encadré « Lien actuel ».",
      "Toutes les fenêtres de la fiche entreprise : un texte sans espace (adresse, identifiant) dans le bas de la fenêtre ne masque plus les boutons.",
    ],
  },
  {
    version: "2.1.47",
    date: "2026-12-16",
    highlights: [
      "Fiche entreprise : nouveau bouton « Rapport d'entreprise » dans les actions rapides. Il génère un rapport PDF complet sur la période choisie (30 jours à 12 mois) : support et contrat, infrastructure, supervision, sauvegarde, Cyber & Cloud, événements et projets, chaque domaine pouvant être retiré.",
      "Le rapport commence par une synthèse : état de chaque domaine (OK, à surveiller, critique) et points de vigilance relevés automatiquement, par exemple tickets urgents ou hors SLA, crédit support épuisé, contrat à renouveler, garanties et licences de pare-feu échues, serveurs ou postes en fin de support, alertes critiques, sauvegardes en retard ou en échec, certificats et domaines expirés, MFA incomplet, projets en retard ou hors budget.",
      "Quand l'IA est configurée dans Intégrations, elle rédige la synthèse, les points d'attention, un commentaire par domaine et les prochaines actions à partir des chiffres du rapport ; les points calculés restent listés à côté. Une nouvelle rubrique « Rapports » de la fenêtre IA permet de couper cette fonction.",
      "Le détail complet Cyber & Cloud peut être ajouté en annexe du rapport.",
    ],
  },
  {
    version: "2.1.46",
    date: "2026-12-16",
    highlights: [
      "Fiche entreprise → Cyber & Cloud : Antivirus, Antispam, Tenant Microsoft, Nom de domaine, Certificats SSL et Licences & abonnements s'exportent en PDF ou en CSV avec le bouton de téléchargement de chaque vue. L'export reprend les données affichées : indicateurs, postes, politiques, quarantaine, domaines, utilisateurs, licences, historique…",
      "Nouveau bouton « Exporter Cyber & Cloud » sous la liste des rubriques : un seul PDF (page de garde, sommaire, une partie par rubrique) ou une archive ZIP avec un CSV par rubrique. Il suit le filtre de site actif, lit les intégrations en direct et reprend la dernière synchronisation quand une lecture échoue.",
      "Les CSV s'ouvrent directement dans Excel (point-virgule, accents conservés) ; les valeurs qui ressemblent à une formule sont neutralisées.",
    ],
  },
  {
    version: "2.1.45",
    date: "2026-12-15",
    highlights: [
      "Fiche entreprise → « Personnaliser le portail client » : la fenêtre « Portail client de l'entreprise » défile de nouveau jusqu'en bas ; les réglages qui dépassaient la hauteur de l'écran étaient masqués.",
      "Fiche entreprise : les actions rapides de la colonne de droite restent toutes sur une seule ligne, les boutons se resserrant légèrement quand la place manque.",
    ],
  },
  {
    version: "2.1.44",
    date: "2026-12-15",
    highlights: [
      'Prestations → Tâches → rapport PDF : la génération échouait avec le message « Attempting to parse an unsupported color function "color" » quand le thème Olive ou un thème sombre était actif. Le rapport se génère de nouveau, et ses pages restent sur fond blanc en couleurs claires quel que soit le thème.',
      "Tous les rapports PDF (tâches, campagnes, KPI, parc, rapports personnalisés) convertissent désormais avant la capture les couleurs modernes que le moteur d'export ne sait pas lire, au lieu d'échouer.",
    ],
  },
  {
    version: "2.1.43",
    date: "2026-12-15",
    highlights: [
      "UniFi, centre de supervision : une entreprise ne reçoit plus que les appareils de sa console et de son site. Auparavant, faute de filtre correct, chaque entreprise liée recevait les appareils hors ligne de tout le tenant UniFi (par exemple une Dream Machine Pro rangée sur une autre console). Les alertes ainsi mal rattachées se ferment d'elles-mêmes au relevé suivant.",
      "Lecture site par site via le connecteur cloud UniFi ; sur une console à plusieurs sites que l'on ne peut pas séparer, seuls les appareils déjà importés dans le matériel de l'entreprise ouvrent une alerte. Dissocier une entreprise ferme aussitôt ses alertes UniFi ; changer son lien la relit tout de suite.",
      "Fiche entreprise → « Lier un site UniFi » refait : consoles avec modèle, IP, état et nombre de sites, recherche, site choisi d'office quand la console n'en a qu'un, aperçu des appareils qui seront supervisés, avertissement quand la console ou le site est déjà lié à une autre entreprise. « Importer depuis UniFi » suit la même présentation.",
      "Administration → Intégrations → UniFi : une seule clé Site Manager (clés Network et Carrier Fabric en options avancées), test qui vérifie aussi la lecture par site, nouvel onglet « Entreprises liées » avec la console et le site de chaque entreprise, consoles introuvables ou hors ligne et sites partagés signalés.",
    ],
  },
  {
    version: "2.1.42",
    date: "2026-12-15",
    highlights: [
      "Centre de supervision, mode TV (écrans tactiles) : toucher une alerte ouvre son volet sur la droite, avec tout ce qu'il propose : créer ou ouvrir le suivi, mettre en pause, historique de l'alerte, message de la sonde, courbes, alertes précédentes et doublons. Les boutons sont à la taille d'un doigt.",
      "Le volet se referme en touchant à côté, en le glissant vers la droite, avec ✕ ou Échap ; laissé sans qu'on y touche, il se referme seul au bout de 2 minutes. Les fenêtres Suivi et Pause s'ouvrent dans le plein écran, sans le quitter ; les liens vers l'équipement, l'entreprise, le ticket ou l'historique complet quittent d'abord le mode TV.",
      "Mode TV : chaque ligne montre son suivi avec la pastille du nombre de notes (ou « Créer un suivi » pour une alerte à prendre), à toucher pour ouvrir la fenêtre du suivi. La file ne défile plus seule tant qu'un volet ou une fenêtre est ouvert, ni pendant 45 secondes après un toucher.",
    ],
  },
  {
    version: "2.1.41",
    date: "2026-12-15",
    highlights: [
      "Planning : nouvelle vue « Tournée » pour préparer la journée d'un technicien. On y ajoute ses tickets à planifier, ses rendez-vous du jour, des adresses libres et une pause ; les heures de passage et les trajets sont calculés, avec une carte de la tournée.",
      "Alertes sur chaque arrêt : retard sur un rendez-vous à heure fixe, passage hors des disponibilités du demandeur, chevauchement avec un autre rendez-vous, fin de journée dépassée. « Optimiser » réordonne les arrêts pour rouler moins en respectant ces contraintes.",
      "« Publier » crée les interventions dans le planning du technicien et le prévient (notification « Tournée publiée », réglable dans le centre de notifications). Il suit sa tournée, coche ses arrêts faits ou non faits, ouvre l'itinéraire dans Google Maps ou imprime sa feuille de route.",
      "Dans le calendrier, les interventions d'une tournée ouvrent la tournée et se déplacent depuis celle-ci. Les trajets sont des estimations (distance et vitesse moyenne, hors trafic).",
      "Droits et confidentialité : préparer une tournée demande de modifier le planning, la publier aussi d'y créer des événements ; on n'y ajoute que des tickets qu'on peut consulter. Le planning privé d'un technicien reste privé : ses collègues ne voient de sa tournée que les heures, et un rendez-vous privé d'un autre ne s'y intègre pas.",
      "Sites des entreprises : la recherche de position d'une adresse passe désormais par le serveur (elle était bloquée par la politique de sécurité du navigateur).",
    ],
  },
  {
    version: "2.1.40",
    date: "2026-12-15",
    highlights: [
      "Règles d'alerte : nouveau bloc « Par provenance », avec une ligne par outil intégré (Checkmk, Proxmox, virtualisation Hyper-V / AWS / Azure, Bitdefender, UniFi, HYCU, Mailinblack, OVHcloud, agent RMM Veritas).",
      "Pour chaque outil : couper ses alertes (celles déjà ouvertes se ferment à l'enregistrement), ne garder que ses critiques, ou faire arriver ses alertes dans la file sans popup ni son.",
      "Les alertes Bitdefender, UniFi, HYCU, Mailinblack, OVH, Proxmox et de virtualisation suivent désormais ces réglages ; la virtualisation respecte aussi « Types de matériel surveillés ».",
    ],
  },
  {
    version: "2.1.39",
    date: "2026-12-15",
    highlights: [
      "Mise à jour : un bouton « Message de maintenance » ouvre directement le bandeau qui prévient les utilisateurs avant de lancer la mise à jour, depuis l'administration comme depuis le menu du compte.",
      "Administration : « Message de maintenance » passe dans la section Plateforme, juste après « Mise à jour ». Son adresse (/admin/maintenance) ne change pas.",
    ],
  },
  {
    version: "2.1.38",
    date: "2026-12-14",
    highlights: [
      "Fiche ticket : l'ouvrir (avec ses notes internes) demande le droit de consulter les tickets de ce type (support ou services). Sans ce droit, on garde l'accès à ses propres tickets (demandeur, assigné, créateur) et, avec « Ouvrir un ticket depuis l'événement », aux tickets liés au planning.",
      "Installation : la page publique d'état ne renvoie plus le mot de passe de la base. Laissé vide dans l'assistant, le mot de passe configuré est conservé, et seulement vers le même serveur.",
      "Tests de connexion PostgreSQL et SMTP : le mot de passe enregistré n'est réutilisé que vers le même serveur et le même compte ; sinon il faut le ressaisir.",
      "Collecteurs par webhook : le jeton est vérifié avant de lire les pièces jointes, et le nombre de champs est limité.",
      "Formulaires de support publics : 10 envois par 10 minutes et par adresse, captcha utilisable une seule fois, textes bornés, libellés repris du formulaire, et plus aucun identifiant interne (utilisateurs, équipes) dans la page publique.",
      "Test d'un contrôleur UniFi : seule l'adresse du contrôleur est utilisée (pas de chemin), sans redirection, et la réponse du serveur distant n'est plus renvoyée.",
      "Commentaires et e-mails affichés : un élément ne peut plus flotter au-dessus de la page (position fixe, z-index). Les modèles insérés dans l'éditeur sont nettoyés.",
      "Ancienne adresse /rmm : mêmes contrôles d'accès que /api/rmm.",
    ],
  },
  {
    version: "2.1.37",
    date: "2026-12-14",
    highlights: [
      "Sécurité des sessions : un compte désactivé, rétrogradé ou dont le mot de passe change perd son accès en quelques secondes au lieu de garder sa session jusqu'à 24 h. Les droits sont relus à chaque requête.",
      "Connexion : après 10 mots de passe faux sur un même compte (quelle que soit l'adresse IP), il faut attendre 15 minutes ; après 8 codes MFA faux, idem. Un code MFA déjà utilisé est refusé, et le secret MFA est désormais chiffré en base.",
      "Le lien de réinitialisation du mot de passe ne part plus que par e-mail, jamais dans la réponse du serveur. Une installation hors Docker démarre maintenant en mode production.",
      "Usurpation d'identité : le retour à son propre compte exige sa vraie session d'agent ; une usurpation s'arrête si l'agent qui l'a lancée est désactivé.",
      "Droits : un profil dont le nom donne tous les droits est traité comme un profil administrateur ; on ne peut plus changer son propre rôle ou profil sans être administrateur ; seuls les administrateurs accordent les droits réservés (actions à distance RMM, utilisateurs, configuration…).",
      "Paramètres support (catégories ITIL et de services), envois sur les webhooks Teams/Slack et purge du journal d'activité d'un client ou d'un contact demandent maintenant le droit correspondant.",
      "Fichiers affichés dans l'application (coffre-fort, base de connaissance, émojis) : un fichier HTML ou SVG est ouvert dans un espace isolé et ne peut plus exécuter de script.",
      "E-mails entrants, modèles de réponse et suggestions IA : le contenu est nettoyé avant affichage dans l'éditeur ; un objet d'e-mail piégé ne peut plus injecter de code. Les cadres intégrés à la base de connaissance sont limités aux pages https et isolés.",
      "Tests de connexion des intégrations (Bitdefender, Mailinblack, Checkmk, HYCU) : la clé enregistrée n'est réutilisée que pour le serveur enregistré.",
      "Requêtes venant d'un autre site refusées pour toute modification faite avec la session (protection CSRF), en plus des cookies SameSite.",
      "Webhook WhatsApp refusé tant que le secret de l'application Meta n'est pas renseigné ; un code d'enrôlement RMM ne peut plus reprendre la machine d'un autre client ni un agent révoqué.",
      "Image Docker du frontend : en-têtes de sécurité ajoutés (politique de contenu, interdiction d'affichage dans un cadre externe, nosniff…).",
    ],
  },
  {
    version: "2.1.36",
    date: "2026-12-14",
    highlights: [
      "Écran « serveur injoignable » plus léger : un titre et une petite phrase drôle selon le cas (« Personne au bout du fil — Le serveur Veritas ne décroche pas. Il dort peut-être ? »), sans ligne technique.",
    ],
  },
  {
    version: "2.1.35",
    date: "2026-12-14",
    highlights: [
      "Écran « serveur injoignable » : le message dit maintenant ce qui s'est vraiment passé, avec un brin d'humour. Navigateur hors ligne, serveur qui ne répond pas, attente trop longue, proxy sans backend (502/504), maintenance (503), erreur interne (500), mauvaise adresse (404), page web au lieu de l'API ou base de données arrêtée : chaque cas a son titre et ce qu'il faut vérifier.",
      "Sous le message, une ligne technique donne la requête et ce qu'elle a renvoyé (par exemple « GET …/api/setup/status → HTTP 502 Bad Gateway »), prête à copier dans un ticket.",
      "La phrase sur la configuration initiale a disparu, la page n'attend plus sans fin au-delà de 15 secondes, et elle réessaie toute seule quand le réseau revient.",
    ],
  },
  {
    version: "2.1.34",
    date: "2026-12-14",
    highlights: [
      "Menu en barre horizontale : quand la largeur le permet, Recherche et Aide s'affichent en icônes à droite, à côté des notifications, au lieu d'être rangées dans le menu « … ». Si la fenêtre devient trop étroite, elles y retournent.",
    ],
  },
  {
    version: "2.1.33",
    date: "2026-12-14",
    highlights: [
      "Nouveau module Projets (Pro) : les demandes client qui deviennent des projets sont suivies à part des incidents, dans une page Projets et un onglet Projets sur chaque fiche entreprise.",
      "Fiche ticket : « Créer un projet » ouvre un projet pré-rempli (client, titre, description). Le ticket reste ouvert et affiche un badge vers son projet ; « Rattacher à un projet » relie un autre ticket du même client.",
      "Fiche projet : vue d'ensemble, plan d'action (tâches glissables, assignées, datées, retards signalés), communication client par e-mail avec historique, temps passé face au budget, tickets liés.",
      "Documents du projet : dossier dédié dans le coffre-fort, rapport PDF téléchargeable et publiable dans le coffre, visible ou non par le client.",
      "Portail client : rubrique Projets en lecture seule avec l'avancement, le plan d'action et les documents partagés. Le temps, le budget et les notes internes ne sont jamais montrés.",
      "Profils : nouveau droit d'accès « Projets » (consulter / modifier) et nouvel événement de notification « Projet créé ou mis à jour ».",
      "Planning : un clic ou un glisser sur le calendrier crée l'événement sur la bonne plage (09:00–12:00 pour un jour, journée entière sur plusieurs jours) ; le numéro du jour ouvre ce jour.",
      "Tenant Microsoft 365 : les indicateurs MFA filtrent la liste des comptes, colonne MFA dans les comptes.",
    ],
  },
  {
    version: "2.1.32",
    date: "2026-12-14",
    highlights: [
      "Campagnes, onglet Comptes : la liste des comptes et celle des exclusions sont paginées (10, 25, 50 ou 100 par page). Les pages suivent le tri, et un filtre ou une recherche ramène en page 1.",
      "Campagnes, Vue d'ensemble : les indicateurs occupent toute la largeur et les cartes côte à côte ont la même hauteur, sans trou dans la mise en page (aussi sur les pages antivirus, antispam et tenant Microsoft 365).",
      "Campagnes, Communication : l'onglet prend toute la hauteur de la page, le texte du message s'agrandit avec elle. Nouveau choix « Message libre » pour écrire un message sans modèle, en gardant les destinataires choisis.",
      "Campagnes, Plan d'action : les intervenants d'une étape se choisissent par recherche (nom ou e-mail) et s'affichent en pastilles retirables, au lieu d'une case par agent.",
    ],
  },
  {
    version: "2.1.31",
    date: "2026-12-14",
    highlights: [
      "Centre de supervision : nouvelle colonne « Provenance » avec le logo de l’outil qui a levé l’alerte (Checkmk, Proxmox, Hyper-V, Bitdefender, HYCU, UniFi, Mailinblack, OVHcloud ou Veritas) et le canal par lequel elle est arrivée : webhook, synchronisation, API, inventaire ou agent RMM.",
      "Checkmk : une alerte remontée par une notification webhook est désormais distinguée d’une alerte relevée par la synchronisation.",
      "La provenance figure aussi dans le panneau de détail d’une alerte, dans l’historique, en mode TV et sur la fenêtre « Nouvelle alerte ». Panneau de détail ouvert, la file n’affiche que le logo.",
      "Recherche : « webhook », « api », « checkmk », « bitdefender »… retrouvent les alertes par provenance, dans la file comme dans l’historique.",
      "Correctifs : le nom d’un périphérique sans fiche ne passe plus à la ligne dans la file ; dans l’historique, la durée et le suivi tiennent sur une ligne.",
    ],
  },
  {
    version: "2.1.30",
    date: "2026-12-13",
    highlights: [
      "Apparence : les thèmes s’affichent en grille de tuiles avec aperçu, et le choix Clair / Sombre se fait directement sur la tuile.",
      "Cinq nouveaux thèmes : Nord, Solarized, Matrix, Arrakis et 2049.",
      "Revue de toutes les pages dans tous les thèmes : cadres et cartes rétablis, barre supérieure mobile aux couleurs du thème, plus aucun bloc resté en bleu marine (Planning…) dans les thèmes sombres, contrastes corrigés sur les boutons pleins, pastilles et libellés.",
      "Menus : la sélection glisse désormais d’un élément à l’autre dans la barre latérale et dans environ 80 menus, onglets et sélecteurs de l’application.",
      "Centre de supervision : dans le panneau d’une alerte, une action par ligne sur toute la largeur.",
      "Historique de supervision : un chevron indique les alertes dépliables et la ligne dépliée est refaite (suivi à gauche, journal à droite). Un clic molette sur le périphérique ou l’entreprise les ouvre dans un nouvel onglet Veritas.",
    ],
  },
  {
    version: "2.1.29",
    date: "2026-12-13",
    highlights: [
      "Campagnes MFA refaites de zéro : cadrage en 5 étapes (objectifs, mode d’obligation, méthodes, périmètre), diagnostic Microsoft Graph en lecture seule avec exclusions justifiées, instantané figé au lancement puis relevé quotidien et courbe de progression.",
      "Suivi de campagne : points d’attention calculés (administrateurs sans second facteur, accès conditionnel en rapport seul, protocoles hérités, SMS autorisé…), plan d’action, e-mails ciblés et journal.",
      "Clôture et rapport : instantané final, bilan avec décisions et prochaines étapes, rapport détaillé aux couleurs du MSP à exporter en PDF, publier dans les documents du client ou envoyer par e-mail.",
      "Pages Antivirus, Antispam et Tenant Microsoft 365 reprises sur un socle commun : indicateurs, tableaux filtrables et fiche de détail.",
      "Nouvelles autorisations Microsoft Graph utilisées (Policy.Read.All, UserAuthenticationMethod.Read.All, AuditLog.Read.All, SecurityEvents.Read.All, Directory.Read.All) : sans elles, le bloc concerné s’affiche « indisponible ».",
      "Centre de supervision : en mode TV, la file d’alertes s’affiche sans carte ni cadre autour ; le bandeau des clients prioritaires n’a plus de fond blanc ; thème olive : en-têtes de tableau sans arrondi.",
    ],
  },
  {
    version: "2.1.28",
    date: "2026-12-13",
    highlights: [
      "Téléphone et tablette : barre supérieure fixe (menu, titre de la page, recherche) et menu latéral plus large avec libellés ; les fiches entreprise, contact, prestataire, matériel et tenant Microsoft 365 affichent leurs sections en onglets défilants ; les listes de tickets et de prestations se limitent à l’ID, au sujet et au statut sur téléphone.",
      "Grand écran : les six domaines du tableau de bord KPI tiennent sur une ligne et la base de connaissances s’élargit ; l’inventaire replie ses filtres sur les écrans étroits.",
      "Tableau de bord KPI : couleurs apaisées (ambre, sable, vert doux) et défilement des onglets réparé.",
      "Supervision : un ordinateur, un portable ou un équipement personnalisé peut désormais être relié à Checkmk ; lignes d’alerte plus compactes et mieux séparées.",
      "Tickets : la fenêtre « Modifier l’alerte » reprend le gabarit commun des fenêtres.",
      "Base de connaissances : marges alignées sur les autres pages et indicateur qui glisse d’une section à l’autre.",
      "Allègement du code : styles inutilisés retirés, sans changement visible.",
    ],
  },
  {
    version: "2.1.27",
    date: "2026-12-13",
    highlights: [
      "Centre de supervision : le bandeau « Clients prioritaires » défile en boucle quand il y a plusieurs clients ou que le texte déborde (pause au survol, fixe si « réduire les animations » est activé) ; vitesse réglable dans Administration → Règles d’alerte → Affichage.",
      "Couleurs plus apaisées : bandeau et badges prioritaires en lavande, tuiles de l’écran TV en ambre sans fond rouge.",
      "Chargement des listes (entreprises, contacts…) : le squelette affiché pendant le chargement a désormais les mêmes marges que la page, plus de saut à l’arrivée des données.",
      "Réorganisation du code par domaine (backend et frontend) pour s’y retrouver plus facilement, sans changement de fonctionnement.",
    ],
  },
  {
    version: "2.1.26",
    date: "2026-12-13",
    highlights: [
      "Liste des entreprises : un badge « Prioritaire » signale les clients en période prioritaire (motif et date de fin au survol).",
      "Tickets : le bandeau du mode jeu disparaît ; le bouton « ticket au hasard » reste utilisable en mode jeu, même sur un ticket en lecture seule ou depuis la corbeille.",
      "Centre de supervision : le bandeau de priorité ne colle plus à la carte des alertes ; le menu d’options d’un ticket s’affiche correctement en thème sombre.",
      "Ménage du code : environ 12 000 lignes de code mort et 4 dépendances inutilisées retirées, une seule fenêtre de confirmation dans toute l’application (corrige la fermeture de celle de suppression d’un mapping Check MK).",
    ],
  },
  {
    version: "2.1.25",
    date: "2026-12-13",
    highlights: [
      "Centre de supervision → fenêtre Suivi sur deux colonnes : infos et note à gauche, journal à droite (chaque colonne défile seule).",
      "File des alertes : toutes les lignes ont la même hauteur, qu’elles aient un message de supervision ou non.",
    ],
  },
  {
    version: "2.1.24",
    date: "2026-12-13",
    highlights: [
      "Administration → E-mails réunit tout ce que Veritas envoie : Modèles (rangés par thème : compte et accès, tickets, abonnements, échanges…), Apparence avec aperçu en direct, Règles personnalisées et Textes réutilisables.",
      "Nouvel agent : « Envoyer une invitation par e-mail » (cochée par défaut) ; l’agent choisit lui-même son mot de passe via un lien valable 72 h.",
      "Notifications ne garde que les connecteurs (Teams, webhooks) et le journal d’envoi ; les règles personnalisées ne proposent plus d’événements qui ne se déclenchent jamais.",
    ],
  },
  {
    version: "2.1.23",
    date: "2026-12-13",
    highlights: [
      "Fiche entreprise → Inviter au portail : un contact existant reçoit son accès ; une personne sans fiche reçoit un lien d’inscription (/portail/inscription, valable 7 jours) et crée elle-même sa fiche contact.",
      "Portail client personnalisé par entreprise : logo, couleur, message d’accueil et communication importante affichée aux contacts.",
      "Administration → E-mails : apparence commune de tous les e-mails (nom affiché, logo, couleurs, signature, pied de page).",
      "Centre de notifications : nouveaux modèles d’e-mail (invitation d’un agent, bienvenue sur le portail) ; les e-mails indispensables, comme « Mot de passe oublié », ne peuvent plus être désactivés.",
    ],
  },
  {
    version: "2.1.22",
    date: "2026-12-13",
    highlights: [
      "Centre de supervision : il garde son état quand on part et qu’on revient (onglet, filtres, recherche, alerte ouverte, tri et page), pour chaque utilisateur.",
      "Volet d’une alerte : un clic molette sur l’entreprise ou le périphérique l’ouvre dans un nouvel onglet, sans quitter le centre. L’entreprise y est désormais cliquable.",
      "Administration : une pastille rouge signale « Mise à jour » quand une nouvelle version est disponible, comme sur le bouton compte.",
    ],
  },
  {
    version: "2.1.21",
    date: "2026-12-13",
    highlights: [
      "Connexion : plus de choix « Agent / Espace client » avant de se connecter. On saisit son email et son mot de passe, et chacun arrive au bon endroit (appli pour l’équipe, portail pour les clients).",
      "Portail client : adresse dédiée /portail, avec l’habillage client, à donner à vos clients. Un client déconnecté y revient automatiquement.",
      "Invitation au portail : le lien reçu par le contact ouvre désormais la page « Activer mon compte » (/portail/activation) ; il choisit son mot de passe et arrive connecté sur son portail. Ce lien ne menait jusqu’ici à aucune page.",
      "Messages d’erreur de connexion en français (identifiants incorrects, compte désactivé, compte pas encore activé, code MFA, trop de tentatives).",
      "Administration → Page de connexion simplifiée : 4 onglets (Modèle, Identité, Textes, Avancé), l’adresse de chaque page avec boutons Copier et Ouvrir, et l’interrupteur d’activation en haut.",
      "8 modèles de page au choix, avec vignette et aperçu : Classique, Inversé, Moitié-moitié, Carte centrée, Plein écran, Verre, Bandeau et Minimal.",
    ],
  },
  {
    version: "2.1.20",
    date: "2026-12-13",
    highlights: [
      "Période de priorité client : sur la fiche entreprise (bouton drapeau), indiquez du … au …, un motif (« Vendanges ») et une consigne pour l’équipe. Pendant la période, un bandeau le rappelle en tête de fiche.",
      "Centre de supervision : les alertes d’un client prioritaire passent en tête de file avec un badge « Prioritaire », la consigne s’affiche dans le détail de l’alerte et un bandeau liste les clients prioritaires du moment.",
      "Chaque nouvelle alerte d’un client prioritaire est notifiée dans la cloche à toute l’équipe de supervision, avec la consigne : l’info ne dépend plus de qui était là le matin.",
      "Mode TV : bouton télévision dans le centre de supervision. Plein écran, gros caractères, défilement automatique, l’écran reste allumé. Indicateurs « Maintenant » (à prendre, attente max, en cours) et « 24 dernières heures » (alertes, résolues, délais médians de prise en charge et de résolution), plus les clients prioritaires.",
      "Alertes regroupées par équipement : quand un même matériel a plusieurs alertes, une seule ligne les résume (nombre, pire sévérité, intervenants) et se déplie au clic.",
      "Correction : avec plusieurs fiches entreprise ouvertes sur un écran étroit, la barre d’onglets pouvait faire planter l’appli.",
    ],
  },
  {
    version: "2.1.19",
    date: "2026-12-13",
    highlights: [
      "Droits : un profil qui n’a que « voir la supervision » accède de nouveau au centre de supervision (la page était masquée de son menu).",
      "Fiabilité : nouveau test de bout en bout qui vérifie qu’un profil en lecture seule consulte la supervision sans pouvoir agir.",
      "Maintenance : mise en forme automatique à chaque commit et contrôles du CI rejoués avant chaque envoi ; 239 avertissements de code en moins.",
    ],
  },
  {
    version: "2.1.18",
    date: "2026-12-13",
    highlights: [
      "Maintenance : le contrôle automatique du code (CI) repasse au vert. Mise en forme uniformisée et tests corrigés, sans changement visible dans l’appli.",
    ],
  },
  {
    version: "2.1.17",
    date: "2026-12-13",
    highlights: [
      "Centre de supervision : lignes d’alerte plus lisibles. La sévérité n’est plus qu’une icône colorée (corail pour critique, ambre pour avertissement, plus de jaune), le titre perd « Warning - » / « Critical - » et le message de la sonde s’affiche juste dessous, en plus grand.",
      "Le matériel et l’entreprise de chaque alerte sont des liens vers leur fiche (clic molette : onglet en arrière-plan).",
      "Actions regroupées à droite : la colonne Suivi disparaît, le bouton « Créer un suivi » est remplacé par le suivi une fois créé, et un ticket lié s’ajoute à côté.",
      "Les lignes n’ont plus de fond coloré selon la sévérité ; une nouvelle alerte clignote en bleu à son arrivée.",
      "Historique : colonnes Alerte (avec sa description), Périphérique et Entreprise, ces deux dernières cliquables.",
    ],
  },
  {
    version: "2.1.16",
    date: "2026-12-13",
    highlights: [
      "Menu de gauche : quand une mise à jour est disponible, le bouton compte affiche de nouveau un petit rond rouge dans son coin, au lieu d’un cadre rouge autour du bouton.",
    ],
  },
  {
    version: "2.1.15",
    date: "2026-12-13",
    highlights: [
      "Centre de supervision : le droit « voir » ne permet plus que la consultation. Prendre une alerte, lier un ticket, mettre en pause ou agir sur un suivi demande désormais le droit « gérer », renommé « Traiter les alertes et gérer les règles ». Les collaborateurs qui traitaient des alertes doivent recevoir ce droit.",
      "Volet d’alerte : la liste des alertes précédentes vient de l’équipement lui-même, au lieu d’être tirée des 150 dernières alertes du parc.",
      "Fiabilité : temps réel partagé entre plusieurs serveurs, file d’alertes rechargée moins souvent quand le temps réel fonctionne, recherche de l’historique plus rapide (nouveaux index) et erreurs internes masquées.",
      "Nettoyage : anciennes actions retirées supprimées, accents corrigés dans les messages de synchronisation Checkmk.",
    ],
  },
  {
    version: "2.1.14",
    date: "2026-12-12",
    highlights: [
      "Rechargement de la page : un seul écran de chargement, à la forme de l’appli (menu à gauche, carte à droite), au lieu de blocs gris plein écran suivis d’une roue. La page réelle prend sa place sans saut.",
    ],
  },
  {
    version: "2.1.13",
    date: "2026-12-12",
    highlights: [
      "Centre de supervision : l’onglet Historique est paginé (10, 25, 50 ou 100 par page, Précédent / Suivant). Seule la page affichée est chargée et la barre reste en bas de la carte.",
      "Volet d’alerte : le chargement des mesures est animé (graphiques fantômes au premier chargement, barre fine au changement de période).",
    ],
  },
  {
    version: "2.1.12",
    date: "2026-12-12",
    highlights: [
      "Centre de supervision : plus de saut visuel en passant d’Alertes à Historique, les deux onglets ont désormais les mêmes marges.",
      "Animations : fondu au changement d’onglet, lignes d’alertes et d’historique qui apparaissent en cascade, sections du volet en léger décalage et détail de l’historique qui glisse en place. Elles sont désactivées si le système demande de réduire les mouvements.",
    ],
  },
  {
    version: "2.1.11",
    date: "2026-12-12",
    highlights: [
      "Administration : menu réorganisé. Tout ce qui touche aux e-mails (envoi SMTP, collecte des e-mails, notifications) est regroupé dans « Messagerie & notifications ».",
      "« Envoi des e-mails » devient une page à part entière (serveur SMTP, identifiants, expéditeur, e-mail de test) ; « Serveur & sauvegardes » ne garde que la base de données et les sauvegardes.",
      "La section « Organisation » est renommée « Équipe & accès ». Les adresses des pages ne changent pas, les anciens liens continuent de fonctionner.",
    ],
  },
  {
    version: "2.1.10",
    date: "2026-12-12",
    highlights: [
      "Règles d’alerte : nouvelle section « Types de matériel surveillés ». Un type coupé (par exemple Alimentation pour les onduleurs) ne crée plus aucune alerte, quelle que soit la source, et ses alertes ouvertes se ferment à l’enregistrement ; ses réglages sont gardés.",
      "Doublons évités : quand un outil (Checkmk, intégrations) et Veritas signalent le même sujet sur un même périphérique (batterie, licence, garantie, disque, hors ligne, mises à jour), une seule alerte reste dans la file ; l’autre est rattachée et visible dans son volet.",
      "Centre de supervision : « Règles d’alerte » s’ouvre dans une fenêtre, sans quitter les alertes.",
      "« Historique de cette alerte » s’affiche dans le volet : journal de cette fois-ci et fois précédentes sur le périphérique. Le volet reste ouvert en revenant de l’historique complet.",
      "Corrections : le lien vers les règles d’alerte n’ouvre plus les paramètres généraux, et les lignes du tableau Checkmk ne sont plus coupées.",
    ],
  },
  {
    version: "2.1.9",
    date: "2026-12-12",
    highlights: [
      "Centre de supervision : chaque ligne d’alerte n’a plus que deux icônes, « Créer un suivi » et « Ouvrir le périphérique ». Le menu « … » et le bouton Suivi sont retirés, la colonne Suivi suffit.",
      "Le volet de l’alerte retrouve toutes ses informations : hôte, adresse IP, alertes fusionnées, actions (ticket, pause, historique), message de la supervision, évolution avec ses graphiques et alertes précédentes.",
      "La colonne Tendance reste affichée quand le volet est ouvert ; une alerte sans courbe affiche un tiret.",
      "Fenêtre Suivi revue : statut et temps passé sur une ligne, saisie avec durées en un clic (5 min, 15 min, 30 min, 1 h) et journal regroupé par jour, où les notes ressortent et les événements automatiques restent discrets.",
    ],
  },
  {
    version: "2.1.8",
    date: "2026-12-12",
    highlights: [
      "Portail client : nouvelle section Supervision. Le client voit les alertes de ses équipements avec leur gravité et leur état (détectée, prise en charge, résolue), sans les notes de l’équipe ni les détails techniques.",
      "Les alertes en cours apparaissent aussi sur le tableau de bord du portail et dans une colonne Alertes de la liste des équipements.",
      "Toutes les pages du portail sont refaites sur une même mise en page : tableau de bord, tickets, équipements, services, cybersécurité, contrat, base de connaissances, coffre-fort et profil.",
      "Tickets du portail : liste triable avec recherche, statut dans l’en-tête de la fiche et bandeau quand une réponse du client est attendue.",
      "Données corrigées : nombre de tickets ouverts exact, options du contrat de nouveau visibles, totaux d’équipements cohérents, inventaire brut des postes et message interne de cybersécurité plus envoyés au client.",
    ],
  },
  {
    version: "2.1.7",
    date: "2026-12-12",
    highlights: [
      "Centre de supervision : « Créer un suivi » depuis une alerte ouvre une fenêtre dédiée où l’on note ce que l’on a constaté ou fait, avec le temps passé. Les notes ne sont plus dans l’alerte.",
      "Colonne Suivi : une pastille indique le nombre de notes du suivi ; un clic ouvre sa fenêtre.",
      "Les suites (tâche, devis, ticket client, à surveiller) sont retirées : onglets Alertes et Historique seulement.",
      "Panneau de l’alerte allégé : plus de titre ni d’explications, seulement les infos utiles ; les alertes les plus récentes s’affichent en premier et la colonne Tendance n’est plus rognée.",
    ],
  },
  {
    version: "2.1.6",
    date: "2026-12-12",
    highlights: [
      "Centre de supervision simplifié : les onglets Alertes, Suites et Historique sont dans la carte, et les alertes forment une seule liste (celles à prendre en tête, filtre « Les miennes »).",
      "Sur une alerte prise, deux boutons clairs : « Noter » ouvre directement la note, « Suite » propose tâche, devis, ticket client ou à surveiller.",
      "Panneau de l’alerte réorganisé : l’intervention en une ligne, puis Noter, Et ensuite ? (suites suggérées et 4 choix) et le journal.",
      "Colonne Suivi en clair (« 1 note », « 2 suites ») et titre d’alerte toujours lisible quand le panneau est ouvert.",
    ],
  },
  {
    version: "2.1.5",
    date: "2026-12-12",
    highlights: [
      "Entreprises : survoler la colonne Modules affiche toutes les options du contrat, avec leur icône.",
      "Fiche entreprise : survoler une icône d’option du contrat affiche son nom.",
    ],
  },
  {
    version: "2.1.4",
    date: "2026-12-12",
    highlights: [
      "Centre de supervision repensé en trois onglets : Alertes (À prendre, En cours, Les miennes), Suites et Historique.",
      "« Je prends » ouvre une intervention : journal des actions, temps passé ; elle se ferme seule quand toutes ses alertes sont résolues et se rouvre si l’alerte revient.",
      "Une alerte qui disparaît passe 10 minutes « en observation » avant de se résoudre : fini les alertes qui clignotent.",
      "Suites suggérées selon l’alerte : faire du tri, demander un devis (disques, licences, domaine), prévenir le client, surveiller.",
      "Nouvelles sources dans le centre : Bitdefender, HYCU, UniFi, Mailinblack et OVH, relevées en tâche de fond avec un nombre d’appels limité.",
    ],
  },
  {
    version: "2.1.3",
    date: "2026-12-12",
    highlights: [
      "Base de connaissances ouverte aux profils standards : lecture pour Lecture, rédaction pour Agent et Collaborateur, suppression pour Superviseur.",
      "Sessions limitées à 7 jours après la connexion ; un changement de mot de passe ferme les autres sessions.",
      "Réglages : les mots de passe et clés ne sont plus renvoyés en clair à l’interface (affichés masqués, conservés si on ne les retape pas).",
      "Collecte mail : secrets chiffrés, certificat IMAP vérifié par défaut, et les journaux n’écrasent plus une modification en cours.",
      "Mise à jour déplacée dans Administration › Plateforme ; Patch notes accessible à tous depuis une 4ᵉ icône en bas du menu.",
    ],
  },
  {
    version: "2.1.2",
    date: "2026-12-12",
    highlights: [
      "Sécurité : contrôle des droits renforcé (adresses en majuscules, test de webhook réservé aux administrateurs des notifications, accès au portail d’un contact réservé au droit Portail).",
      "Sécurité : seuls les pièces jointes de tickets et les avatars restent accessibles par lien direct ; les autres fichiers passent par des accès contrôlés.",
      "Intégrations : délais d’expiration sur l’IA, les webhooks, Checkmk et Microsoft 365 pour ne plus bloquer l’interface.",
      "Menu latéral regroupé en sections titrées (Clients, Activité, Services managés, Pilotage) et libellés clarifiés.",
      "Nouvel onglet repensé : recherche immédiate, éléments récents et créations rapides.",
      "Ticket : l’historique des événements ne renvoie plus d’erreur à l’ouverture.",
    ],
  },
  {
    version: "2.1.1",
    date: "2026-12-12",
    highlights: [
      "Tableau de bord KPI : les rapports programmés peuvent viser toute l'activité, une entreprise ou un agent. Le PDF et l'objet du mail indiquent la cible.",
      "Programmations : un clic sur une programmation l'ouvre en modification (formulaire ramené à l'écran, carte mise en évidence), et un bouton la met en pause ou la réactive.",
      "Générateur de rapport : la synthèse de direction va à l'essentiel (5 priorités, sans graphiques par défaut).",
      "Graphiques du tableau de bord : axes, graduations et infobulles affichés ; échelle de disponibilité resserrée.",
      "Cybersécurité : le point « sans protection de base » ne compte plus que les entreprises sans sauvegarde ou sans antivirus.",
    ],
  },
  {
    version: "2.1.0",
    date: "2026-12-12",
    highlights: [
      "Base de connaissances entièrement refaite, dans l'esprit d'Outline : plusieurs agents peuvent écrire en même temps dans le même document, avec les curseurs et la présence de chacun.",
      "Éditeur au style Markdown : raccourcis au fil de la frappe (#, -, >, ```, [ ]), menu « / » pour insérer un bloc, « @ » ou « [[ » pour lier un document, import et export en .md.",
      "Documents imbriqués à volonté dans des collections (couleur, icône, description), réorganisables par glisser-déposer.",
      "Discussions sur un passage du texte (Ctrl+Alt+M), favoris, modèles, recherche Ctrl+K, sommaire, « Référencé dans » et historique regroupé par tranche de 10 minutes.",
      "Le portail client, le partage aux entreprises et contacts et les liens publics fonctionnent comme avant.",
      "Menu « Mise à jour » (compte, administrateurs) : vérifie la dernière version et met Veritas à jour depuis l'interface. Un point signale qu'une mise à jour est disponible.",
      "Tableau de bord KPI : santé globale par domaine, points d'attention, cockpits Prestations, Cybersécurité, Supervision et Rapports, et génération d'un rapport PDF.",
    ],
  },
  {
    version: "2.0.99",
    date: "2026-12-12",
    highlights: [
      "Centre de supervision simplifié : une alerte se ferme uniquement automatiquement (retour OK de la supervision). On peut la prendre en charge, créer ou ouvrir son ticket, mettre le service ou le périphérique en maintenance, et consulter l'historique.",
      "Retirés : la corbeille (mise à la corbeille, restauration, suppression), la résolution manuelle, « Ignorer », « Libérer », la fusion d'alertes, la relance de synchronisation depuis une alerte et la sélection multiple.",
      "Retirées : les échéances (contrats et licences) ne sont plus des alertes du centre de supervision.",
      "Graphiques d'une alerte : infobulles lisibles en thème sombre, et l'axe de l'espace disque n'affiche plus des « To » pour quelques Go.",
    ],
  },
  {
    version: "2.0.98",
    date: "2026-12-12",
    highlights: [
      "Tickets liés à une alerte : quand l'alerte revient à la normale, une note interne est ajoutée au ticket et les techniciens assignés sont notifiés. Le ticket reste ouvert : c'est au technicien de vérifier puis de le fermer.",
      "Liste des tickets : badge « Alerte résolue » sur les tickets ouverts dont l'alerte de supervision est revenue à la normale.",
      "Si la même alerte revient alors que son ticket est encore ouvert, elle se rattache à ce ticket (pas de nouveau ticket) et une note « L'alerte est revenue » y est ajoutée.",
    ],
  },
  {
    version: "2.0.97",
    date: "2026-12-12",
    highlights: [
      "Historique des alertes : trié par défaut du plus récent au plus ancien.",
      "L'onglet Historique prend toute la largeur, même si une alerte était sélectionnée dans la file.",
    ],
  },
  {
    version: "2.0.96",
    date: "2026-12-12",
    highlights: [
      "Historique des alertes : le bouton « Réouvrir » est retiré (sur chaque ligne et en sélection multiple). Une alerte se ferme uniquement de façon automatique, quand la supervision la voit revenue à la normale.",
    ],
  },
  {
    version: "2.0.95",
    date: "2026-12-12",
    highlights: [
      "Centre de supervision : le volet Historique d'une alerte glisse depuis la droite à l'ouverture et repart de la même façon à la fermeture.",
    ],
  },
  {
    version: "2.0.94",
    date: "2026-12-12",
    highlights: [
      "Rapports : nouveau « Rapport de parc », proposé en premier. Choisissez une entreprise, cochez les matériels (par famille, avec filtre) et Veritas génère l'inventaire : aperçu, PDF, envoi par e-mail et enregistrement dans la bibliothèque et le coffre-fort.",
      "Centre de supervision : le volet Historique est plus large et aéré ; le tableau tient dans le volet sans couper la colonne de droite.",
    ],
  },
  {
    version: "2.0.93",
    date: "2026-12-12",
    highlights: [
      "Centre de supervision : les alertes de stockage Proxmox ont leur courbe d'occupation sur 24 h dans la colonne Tendance.",
      "Les alertes Proxmox, Hyper-V, AWS et Azure ne sont plus marquées « Données périmées » à tort : elles le deviennent seulement si leur synchronisation ne les a pas revues depuis 2 h.",
      "Le volet Historique d'une alerte s'ouvre en entier par-dessus la page, en-tête et bouton Fermer compris.",
    ],
  },
  {
    version: "2.0.92",
    date: "2026-12-12",
    highlights: [
      "Intégrations Proxmox, Hyper-V, AWS et Azure : l'entreprise se choisit en tapant son nom, avec suggestions (accents ignorés, navigation au clavier), au lieu d'une liste de toutes les entreprises.",
    ],
  },
  {
    version: "2.0.91",
    date: "2026-12-12",
    highlights: [
      "Intégrations : nouvelle section « Virtualisation & cloud » avec Proxmox VE, Microsoft Hyper-V, Amazon Web Services et Microsoft Azure.",
      "Hyper-V : l'agent Veritas installé sur l'hôte lit les VM, la réplication, les points de contrôle, la dernière sauvegarde VSS et les volumes, sans port à ouvrir ni mot de passe.",
      "AWS : instances EC2 de plusieurs régions, volumes, contrôles d'état et sauvegardes AWS Backup, avec une clé IAM en lecture seule.",
      "Azure : machines virtuelles d'un abonnement, tailles, disques, IP et sauvegardes Azure Backup, avec une application en rôle Lecteur.",
      "Les machines sont importées comme serveurs (rattachées par nom puis par IP, sans écraser les valeurs saisies) et ouvrent des alertes : sauvegarde en échec ou trop ancienne, contrôle d'état en échec, volume plein, point de contrôle oublié.",
    ],
  },
  {
    version: "2.0.90",
    date: "2026-12-11",
    highlights: [
      "Proxmox : un serveur déjà saisi sous un autre nom que sa VM est rattaché par son adresse IP au lieu d'être créé en double.",
      "Proxmox : vCPU, RAM, stockage et système (Debian, Ubuntu, Linux, Windows…) sont remplis pour les nœuds, VM et conteneurs.",
      "Proxmox : une valeur saisie à la main n'est jamais écrasée ; une valeur écrite par Proxmox suit les changements de la VM.",
      "Proxmox : l'IP fixe inscrite dans la configuration est reprise, même pour une VM arrêtée.",
    ],
  },
  {
    version: "2.0.89",
    date: "2026-12-11",
    highlights: [
      "Proxmox : une sauvegarde en échec ou un stockage qui passe en critique ouvre une alerte critique au lieu de garder l'ancien avertissement.",
    ],
  },
  {
    version: "2.0.88",
    date: "2026-12-11",
    highlights: [
      "Proxmox : les sauvegardes sont lues dans les journaux des tâches, VM par VM, avec le message d'erreur en cas d'échec. Le rôle en lecture seule suffit.",
      "Proxmox : la limite d'âge d'une sauvegarde suit le rythme du job (un job hebdomadaire laisse 8 jours).",
      "Proxmox : formulaire de connexion réorganisé en sections alignées, guide du jeton repliable.",
      "Proxmox : inventaire revu, colonnes alignées, états traduits, dates de sauvegarde relatives et VM hors job regroupées.",
    ],
  },
  {
    version: "2.0.87",
    date: "2026-12-11",
    highlights: [
      "Nouvelle intégration Proxmox VE : connexion par jeton API en lecture seule, un ou plusieurs clusters, chacun rattaché à une entreprise.",
      "Proxmox : les nœuds, VM et conteneurs deviennent des serveurs de l'entreprise (rattachés par nom aux serveurs existants), avec IP, mémoire et état de sauvegarde.",
      "Proxmox : inventaire des nœuds, VM, stockages et jobs de sauvegarde, et synchronisation automatique toutes les 30 minutes.",
      "Proxmox : alertes dans le centre de supervision pour un nœud hors ligne, un stockage trop plein et une sauvegarde en échec, trop ancienne ou jamais faite.",
      "Alertes : nouvelle colonne Tendance avec la mini-courbe, et le message de la supervision en deuxième ligne au lieu du nom du service répété.",
    ],
  },
  {
    version: "2.0.86",
    date: "2026-12-11",
    highlights: [
      "Alertes Checkmk : chaque ligne de la liste affiche une mini-courbe des 6 dernières heures de la mesure en cause, avec sa valeur actuelle et le seuil d'alerte.",
      "Volet d'alerte : le graphique suit le type d'alerte, CPU pour une alerte CPU, mémoire pour une alerte mémoire, disque pour une alerte disque, en commençant par la mesure qui dépasse son seuil.",
      "Volet d'alerte : la vue d'ensemble de l'hôte est retirée.",
    ],
  },
  {
    version: "2.0.85",
    date: "2026-12-11",
    highlights: [
      "Volet d'alerte : les actions remontent juste sous le message de la supervision.",
      "Volet d'alerte : nouvelle vue d'ensemble de l'hôte avec processeur, mémoire et chaque disque, leur valeur actuelle et leur courbe sur la période choisie.",
      "Volet d'alerte : les compteurs du service Memory (active, cached…) s'affichent en Mo au lieu d'octets bruts.",
    ],
  },
  {
    version: "2.0.84",
    date: "2026-12-11",
    highlights: [
      "Volet d'alerte : les 8 mesures les plus utiles d'abord (celles du graphique et celles avec un seuil), les autres derrière « Afficher les autres mesures ».",
    ],
  },
  {
    version: "2.0.83",
    date: "2026-12-11",
    highlights: [
      "Centre de supervision : le volet d'une alerte Checkmk affiche maintenant l'évolution des mesures du service (1 h, 6 h, 24 h ou 7 jours) avec les seuils d'alerte et critique en pointillés.",
      "Le même volet liste toutes les mesures actuelles avec leur jauge (mémoire, disque, CPU…), et les détails complets renvoyés par Checkmk.",
    ],
  },
  {
    version: "2.0.82",
    date: "2026-12-11",
    highlights: [
      "Checkmk 2.5 : états des hôtes et services de nouveau remontés dans les fiches équipement. Cette version refuse le filtre de site, que Veritas retire désormais de toutes ses requêtes.",
    ],
  },
  {
    version: "2.0.81",
    date: "2026-12-11",
    highlights: [
      "Checkmk : la synchronisation automatique des équipements fonctionne de nouveau. Ses appels internes n'étaient plus autorisés et chaque hôte finissait en échec.",
      "Checkmk 2.5 : la lecture groupée des états fonctionne avec cette version, qui refuse le filtre de site. Veritas ne repasse plus hôte par hôte.",
    ],
  },
  {
    version: "2.0.80",
    date: "2026-12-11",
    highlights: [
      "Administration › Licence : une seule carte claire (offre, client, agents, expiration, clé) avec « Revérifier » à portée de main, qui ne s'étire plus sur toute la largeur de l'écran.",
    ],
  },
  {
    version: "2.0.79",
    date: "2026-12-11",
    highlights: [
      "Administration › Licence : page simplifiée. L'offre, le client, les agents, l'expiration et la clé en un coup d'œil ; « Changer de clé » et l'activation hors ligne deviennent de simples liens.",
    ],
  },
  {
    version: "2.0.78",
    date: "2026-12-11",
    highlights: [
      "Licence Pro : une nouvelle instance contacte directement le serveur de licences Veritas. Plus aucun secret à copier dans le .env : il suffit de saisir la clé.",
      "Licence Pro : les réponses du serveur de licences sont signées (Ed25519) et vérifiées par Veritas ; une réponse non signée ou un fichier d'activation modifié est refusé.",
      "Licence Pro : chaque licence couvre un nombre d'instances défini ; le message indique clairement quand la limite est atteinte ou quand l'instance est bloquée.",
      "Assistant de démarrage et Administration › Licence : la vraie raison d'un refus d'activation s'affiche au lieu d'un code d'erreur.",
    ],
  },
  {
    version: "2.0.77",
    date: "2026-12-11",
    highlights: [
      "Collecte mail : nouveaux types de collecteur Microsoft 365, Google Workspace / Gmail, webhook HTTP et e-mail entrant poussé (SendGrid, Mailgun, Postmark, Brevo), en plus d'IMAP.",
      "Tickets e-mail : la réponse publique d'un agent part par e-mail au client ; sa réponse revient dans le même ticket (texte cité retiré) et rouvre le ticket en attente.",
      "Collecte mail › Filtrage : expéditeurs bloqués et autorisés, par adresse ou par domaine. Les messages d'expéditeurs bloqués ne créent plus de ticket.",
      "Collecte mail › Quarantaine : réponses automatiques, échecs de remise, no-reply, newsletters et boucles sont retenus avec leur raison ; un clic crée le ticket, autorise ou bloque l'expéditeur.",
      "Fin des boucles entre répondeurs : accusés de réception reconnus par leur objet, même objet répété arrêté, et un seul accusé de réception par adresse et par heure.",
      "Ticket : « Bloquer l'expéditeur » (adresse ou domaine, quarantaine ou rejet, option spam) remplace « Ajouter aux exclusions ».",
      "Sécurité : la configuration des collecteurs est réservée aux droits d'administration et leurs mots de passe ou clés ne sont plus jamais renvoyés au navigateur.",
      "WhatsApp : stickers, vidéos et documents du client tous récupérés (100 Mo), vidéos et vocaux lisibles dans le ticket, envoi adapté aux limites de WhatsApp avec les fichiers refusés signalés.",
      "Le guide « Bienvenue dans Veritas » ne s'affiche qu'une seule fois par compte, sur tous les navigateurs.",
      "Après une mise à jour, un simple rechargement suffit : plus de page blanche nécessitant un rechargement forcé.",
    ],
  },
  {
    version: "2.0.76",
    date: "2026-12-11",
    highlights: [
      "Checkmk › Logs › Synchronisations : chaque hôte en échec affiche sa cause en clair (hôte introuvable, équipement plus relié, Checkmk lent ou injoignable, erreur Checkmk) et la correction à faire.",
    ],
  },
  {
    version: "2.0.75",
    date: "2026-12-11",
    highlights: [
      "Qualité : tous les contrôles automatiques repassent au vert (tests de traduction et des sons d'alerte mis à jour, mise en forme du code harmonisée).",
    ],
  },
  {
    version: "2.0.74",
    date: "2026-12-11",
    highlights: [
      "Champs de date dans toute l'application : l'année s'arrête à 4 chiffres et le curseur passe automatiquement au mois ou à l'heure (avant, on pouvait saisir jusqu'à 6 chiffres).",
    ],
  },
  {
    version: "2.0.73",
    date: "2026-12-08",
    highlights: [
      "Checkmk : onglet « Temps réel » dédié au webhook, séparé de « Synchronisation », et textes raccourcis.",
      "Checkmk › Logs : vue Synchronisations ou Webhook ; un clic sur une ligne montre le détail (hôtes en échec avec leur erreur, résultat expliqué de chaque appel webhook).",
      "Centre de supervision : la popup d'une vraie alerte affiche bien l'entreprise.",
      "Paramètres des alertes : nouveaux sons livrés (Alert, Hammond, Marimba, Retro, UwU, Wizz MSN…), choisis pour chaque événement du centre de supervision.",
      "Les sons déposés dans le dossier des sons (MP3, WAV, OGG, M4A ou WebM) apparaissent automatiquement dans la liste, avec le nom du fichier.",
      "Les dix sons générés de la version précédente sont retirés ; un son introuvable joue le son par défaut.",
    ],
  },
  {
    version: "2.0.72",
    date: "2026-12-07",
    highlights: [
      "Centre de supervision : popup « Nouvelle alerte » refaite et plus calme : « Nouvelle alerte critique ! » avec l'entreprise en sous-titre, puis le périphérique, le service et le détail du contrôle affiché en entier.",
      "Administration › Paramètres des alertes (ex « Son des alertes ») : choix de l'animation de la popup (fondu par défaut, glissement, zoom, aucune, secousse).",
      "Dix nouveaux sons d'alerte proposés par défaut, dont un « Vibreur ».",
      "Checkmk › Synchronisation : liste des 30 derniers appels du webhook et ce que Veritas en a fait (alertes créées, hôte non relié, appel refusé…).",
    ],
  },
  {
    version: "2.0.71",
    date: "2026-12-07",
    highlights: [
      "La notification « Une nouvelle version de Veritas est disponible » ne s'affiche plus que lorsqu'une nouvelle version est réellement déployée.",
      "Plus aucun rechargement automatique de la page : le chargement d'une nouvelle version se fait uniquement en cliquant sur la notification.",
    ],
  },
  {
    version: "2.0.70",
    date: "2026-12-07",
    highlights: [
      "Fiche équipement › Actions à distance : rendu à plat comme les autres sections (plus de cadre arrondi).",
      "Les sous-sections (scripts, résultats, services, processus, mises à jour, logiciels, historique) occupent toute la hauteur disponible.",
      "Scripts : liste à 40 % et contenu du script à 60 %, sur toute la hauteur.",
    ],
  },
  {
    version: "2.0.69",
    date: "2026-12-04",
    highlights: [
      "Modèles de rapports : un bouton « * » sur chaque champ le rend obligatoire ou facultatif en un clic.",
      "Listes de contrôle et opérations : liste libre, prédéfinie (éléments imposés, non modifiables) ou prédéfinie avec ajouts possibles.",
      "Liste de contrôle obligatoire : au choix, au moins une case ou toutes les cases doivent être cochées.",
    ],
  },
  {
    version: "2.0.68",
    date: "2026-12-04",
    highlights: [
      "Modèles de rapports : la liste s'affiche en tableau et l'édition ou la création se fait dans une fenêtre, comme pour les formulaires support.",
      "Affichage conditionnel : un champ ou une étape entière peut n'apparaître que selon la réponse à un champ précédent (égal, différent, contient, renseigné, vide, supérieur, inférieur). Les éléments masqués ne sont ni obligatoires ni repris dans le PDF.",
    ],
  },
  {
    version: "2.0.67",
    date: "2026-12-04",
    highlights: [
      "Rapports personnalisés : créez vos propres modèles dans Administration › Rapports › Modèles (sections, champs, signatures, entreprise, ticket lié, opérations, matériel, photos, check-list…), construits par glisser-déposer comme les formulaires du support.",
      "Page Rapports : distinction entre rapports natifs (état de supervision) et rapports personnalisés ; chaque modèle se remplit étape par étape, avec aperçu, PDF, envoi par e-mail, archivage dans le coffre-fort et suivi sur le ticket lié.",
      "Les anciens rapports d'intervention, d'audit et les types « bientôt disponibles » sont retirés ; les PDF déjà générés restent dans le coffre-fort.",
      "Tablette : la colonne des rapports enregistrés se replie et se déplie.",
    ],
  },
  {
    version: "2.0.66",
    date: "2026-12-03",
    highlights: [
      "Coffre-fort : l'aperçu d'un PDF affiche son nom au lieu d'un identifiant illisible, y compris pour les documents déjà enregistrés (coffre entreprise, portail client, documents du matériel).",
      "Les rapports PDF générés portent désormais leur titre, affiché par les lecteurs PDF.",
      "Enregistrement d'un rapport d'intervention : le message indique un PDF portrait (A4).",
    ],
  },
  {
    version: "2.0.65",
    date: "2026-12-03",
    highlights: [
      "Rapport d'intervention : « Opérations » (avec les photos) et « Matériel » sont deux étapes distinctes ; le rapport compte désormais six étapes.",
      "Photos jusqu'à 15 Mo chacune, réduites automatiquement pour garder un rapport et un PDF légers ; vignettes plus grandes à l'écran et dans l'aperçu.",
    ],
  },
  {
    version: "2.0.64",
    date: "2026-12-03",
    highlights: [
      "Rapport d'intervention sur tablette en paysage : les tableaux « Opérations réalisées » et « Gestion de matériel » ont des champs et des boutons arrondis et espacés (statuts, dépôt / récupération, suppression) au lieu de cases carrées.",
    ],
  },
  {
    version: "2.0.63",
    date: "2026-12-03",
    highlights: [
      "Rapports PDF toujours en A4 portrait : téléchargement, envoi par e-mail et enregistrement dans le coffre-fort client (le rapport d'intervention sortait en paysage).",
      "Étape Validation : l'aperçu du rapport d'intervention reprend la largeur d'une page portrait.",
    ],
  },
  {
    version: "2.0.62",
    date: "2026-12-03",
    highlights: [
      "Rapport d'intervention : envoi du PDF par e-mail depuis l'étape Validation, à un ou plusieurs destinataires (contacts de l'entreprise proposés), avec barre de progression et coche animée une fois l'envoi validé.",
      "Pied de rapport : les icônes des réseaux sociaux ne sont plus blanches sur fond blanc ; la pastille et l'icône s'adaptent aux couleurs du branding.",
      "Enregistrement dans le coffre-fort client : fin de l'erreur 413 sur les PDF de plus de 1 Mo (limite d'envoi du serveur web relevée à 60 Mo).",
      "Signatures du rapport d'intervention : l'alerte affichée à la validation est de nouveau la bonne.",
    ],
  },
  {
    version: "2.0.61",
    date: "2026-12-03",
    highlights: [
      "Rapport d'intervention sur tablette : « Opérations réalisées » et « Gestion du matériel » sont l'une sous l'autre, sur toute la largeur, et chaque section occupe toute la hauteur disponible.",
      "Statuts des opérations simplifiés : « OK », « En attente » (ex-« ANL ») et « KO » avec icône ; le choix actif est franchement coloré, y compris en mode sombre où il ne s'affichait pas.",
      "Contexte : le numéro de ticket est à côté du technicien, deux champs par ligne.",
      "Les signatures ont leur propre étape, entre « Remarques » et « Validation », avec des zones de signature plus grandes.",
      "Fiche matériel sur tablette : la colonne d'informations devient un tiroir pliable à droite, comme sur les fiches entreprise et contact.",
    ],
  },
  {
    version: "2.0.60",
    date: "2026-12-03",
    highlights: [
      "Tablette : le tiroir d'informations des fiches commence sous la barre d'onglets au lieu de passer dessous.",
      "Mode sombre : l'étiquette du site sur les cartes contact de la fiche entreprise est de nouveau lisible.",
    ],
  },
  {
    version: "2.0.59",
    date: "2026-12-03",
    highlights: [
      "Fiches entreprise, contact et prestataire sur tablette : la colonne d'informations devient un tiroir qui se déplie depuis la droite par-dessus le contenu ; le contenu garde toute la largeur et toute la hauteur, chaque section défile normalement.",
      "Animations à l'ouverture et à la fermeture des volets : colonne d'informations (pliable / dépliable) et volet « Ajouter un élément » de l'analyse d'impact.",
      "Badge « En sourdine » sur la même ligne que le nom de l'entreprise, aligné à droite.",
      "Export PNG et PDF de l'analyse d'impact réparés : liens, cadres de redondance et libellés complets ; téléchargement plus fiable sur tablette.",
      "Tracé d'un groupe au doigt : le glisser ne s'interrompt plus en cours de geste.",
    ],
  },
  {
    version: "2.0.58",
    date: "2026-12-03",
    highlights: [
      "Analyse d'impact au doigt : un élément ne se déplace qu'une fois sélectionné (toucher, puis glisser) ; glisser ou pincer par-dessus un élément non sélectionné déplace ou zoome la vue.",
      "Groupes : déplaçables seulement une fois sélectionnés, sur tous les appareils ; le redimensionnement ne s'interrompt plus en cours de geste et les poignées sont plus grandes au doigt.",
      "Nouveau bouton « Mode sélection » sur tablette pour entourer plusieurs éléments d'un glisser.",
    ],
  },
  {
    version: "2.0.57",
    date: "2026-12-03",
    highlights: [
      "Analyse d'impact : un serveur hôte et ses machines virtuelles sont reliés automatiquement (trait pointillé violet), d'après le champ « Serveur hôte » de la fiche.",
      "En sélectionnant un serveur, on choisit son hôte ou on rattache / détache ses VM ; une VM absente de la carte peut y être ajoutée sous son hôte.",
      "Badges « VM » et « Hôte de n VM » sur les éléments ; si l'hôte tombe, ses VM apparaissent impactées.",
      "Cartographie : les VM sont regroupées en éventail sous leur hôte, reliées par le même trait.",
    ],
  },
  {
    version: "2.0.56",
    date: "2026-12-03",
    highlights: [
      "Fiche entreprise en sourdine sur écran réduit : le badge « En sourdine » en double disparaît du header et le bandeau tient sur une seule ligne (échéance, motif, bouton « Réactiver »).",
    ],
  },
  {
    version: "2.0.55",
    date: "2026-12-03",
    highlights: [
      "Centre de supervision : le bouton « En pause » affiche un plot de maintenance, comme sur la fiche équipement.",
      "Même icône pour l'action « Mettre en pause » d'une alerte et dans la fenêtre de mise en pause.",
    ],
  },
  {
    version: "2.0.54",
    date: "2026-12-03",
    highlights: [
      "Fiche équipement en tablette portrait : chaque onglet défile au doigt au lieu d'être coupé (Informations matériel, Activité, Agent RMM, Supervision…).",
      "Onglet Activité : la liste des événements liés garde une hauteur utilisable sous les statistiques.",
      "La colonne d'infos (notes, actions) n'est plus écrasée sous le contenu : la page défile jusqu'à elle.",
    ],
  },
  {
    version: "2.0.53",
    date: "2026-12-03",
    highlights: [
      "Analyse d'impact et cartographie : les éléments en haute disponibilité sont toujours reliés, avec des points qui circulent du principal vers le secondaire, dans la couleur de la paire.",
      "Le lien HA est tracé en ligne droite entre les deux éléments, quelle que soit leur position, et n'est pas enregistré dans la carte.",
      "« Liaisons proposées » ne suggère plus de relier les paires HA, puisque le lien est désormais automatique.",
    ],
  },
  {
    version: "2.0.52",
    date: "2026-12-03",
    highlights: [
      "Rapport d'intervention sur tablette : les étapes passent en barre en haut, le contenu défile d'un bloc sans sections qui se chevauchent, et les boutons Retour / Continuer restent visibles.",
      "Opérations et matériel : en portrait, chaque ligne devient une carte lisible en entier (description, observations, statut en gros boutons). En paysage, tableaux pleine largeur avec des lignes plus hautes.",
      "Photos : nouveau bouton « Prendre une photo » sur écran tactile, qui ouvre directement l'appareil photo. « Ajouter des photos » ouvre toujours la galerie.",
      "Signatures : plus de perte à l'écran après une rotation de la tablette, l'ouverture du clavier ou un retour sur l'étape. Zone de signature plus grande.",
      "Validation des rapports : sur écran étroit, l'aperçu défile et les boutons PDF / Enregistrer / Modifier restent en bas au lieu de sortir de l'écran.",
      "Champs à 16 px sur tablette : l'iPad et Android ne zooment plus la page à la saisie.",
    ],
  },
  {
    version: "2.0.51",
    date: "2026-12-03",
    highlights: [
      "Fiche entreprise : un onglet sur le bord droit de l'écran masque ou affiche la colonne d'informations (contrat, sites, contacts…), pour donner toute la largeur au contenu. Le choix est mémorisé.",
      "Cartographie et analyse d'impact sur tablette : glisser au doigt déplace la carte et pincer zoome, sans touche Ctrl. À la souris, la sélection au lasso reste inchangée.",
      "Skins Olive, Miami et XP : les squelettes de chargement (accueil, synchro Microsoft 365, signets) prennent les gris du thème au lieu du blanc ou du bleu classique.",
    ],
  },
  {
    version: "2.0.50",
    date: "2026-12-01",
    highlights: [
      "Centre de supervision en direct, pensé pour l'écran TV : plus de rechargement visible, heure de la dernière synchro, popup « Nouvelle alerte » centrée et sonore, lignes animées à l'arrivée et au départ, bouton d'alerte de test et de rechargement complet.",
      "Sons des alertes personnalisables dans Administration → Sons des alertes (nouvelle alerte critique ou avertissement, retour à la normale), avec envoi de vos propres fichiers.",
      "Workflow N2 simplifié : trois actions (Je prends, Ticket, Pause avec date de fin obligatoire). Les alertes Checkmk se ferment d'elles-mêmes quand le problème disparaît, et une alerte en pause revient si le problème persiste.",
      "Entreprise en sourdine : depuis la fiche entreprise, coupez toutes ses alertes le temps d'une intervention sur site. En-tête et bandeau orange, entreprise listée dans le panneau « En pause » du centre, et contrôle immédiat de ses équipements à la réactivation.",
      "Checkmk : temps réel par webhook (les maintenances Checkmk sont ignorées), bouton de test et dernier appel reçu, Surveillance et Temps réel réunies en une section Synchronisation, une synchro bloquée ne reste plus figée.",
      "Règles d'alerte simplifiées en trois blocs : Checkmk, agents RMM et échéances.",
      "RMM : 15 scripts prêts à l'emploi chargés dans la bibliothèque (nettoyage disque, Windows Update, réseau, Defender, BitLocker, impression, GPO, santé Linux…), onglet Logiciels plus clair, erreurs des listes de services et de processus affichées, en-tête d'un périphérique sous RMM sur une seule ligne. Agent Windows 1.2.1.",
    ],
  },
  {
    version: "2.0.49",
    date: "2026-12-01",
    highlights: [
      "Administration réorganisée : nouvel écran Plateforme → Serveur & données, qui réunit la base de données, les sauvegardes (auparavant dans Maintenance) et l'envoi des e-mails (auparavant dans Paramètres généraux).",
      "Paramètres généraux : l'onglet Email disparaît, les boîtes mail se gèrent uniquement dans Tickets → Collecte mail.",
      "Profils & droits : les profils, l'accès aux pages et les droits d'action sont réunis au même endroit. Collaborateurs garde les agents, les équipes et le planning.",
      "Rapports : 4 onglets au lieu de 9 (identité et logos, coordonnées et réseaux, en-tête et pied de page, apparence).",
      "Fil tech & cybersécurité : le menu porte le même nom que sur l'accueil et l'onglet Paramètres, qui ne servait qu'à réinitialiser, est retiré (le bouton Réinitialiser reste en bas de la liste).",
    ],
  },
  {
    version: "2.0.48",
    date: "2026-11-30",
    highlights: [
      "Administration, rapports et fiches entreprise traduits en allemand, italien et espagnol : plus de textes vides ni de pages restées en français (permissions, notifications, collecte mail, licence, page de connexion, rapport d'audit, HYCU, UniFi).",
      "Notifications : l'onglet Règles et sa fenêtre d'édition sont traduits, et la notification de mention dans un ticket a enfin un nom lisible.",
      "Flux actualités : catégories traduites et tableau placé juste sous son titre. Onglet Langue avec une vraie icône de langues.",
      "Rapports : les coordonnées laissées vides montrent celles de l'organisation qui seront reprises. « Builder » devient « éditeur ».",
      "Maintenance : le bandeau d'information a un titre. Prestations : les onglets parlent de prestations comme la barre latérale.",
      "Entreprises : les filtres de contrat ne se confondent plus avec le statut actif/inactif de l'entreprise.",
      "Skin Miami : la liste des règles de notification et les blocs de l'injection ne sont plus arrondis en ellipse.",
    ],
  },
  {
    version: "2.0.47",
    date: "2026-11-30",
    highlights: [
      "Campagne MFA : les dates de début et de fin ne sont plus décalées d'un jour, les onglets ne sont plus coupés et les compteurs Microsoft Security sont lisibles.",
      "Campagne MFA, liste des utilisateurs : une colonne Admin et une colonne MFA qui montre les méthodes de chaque personne, ou « Aucune » en rouge. Le tableau tient en largeur.",
      "Campagne : lancer, mettre en pause, reprendre et arrêter se font depuis la barre d'actions en haut à droite ; la colonne de gauche garde le rapport et la remise à zéro.",
      "La page d'une campagne s'affiche de nouveau sur téléphone.",
      "Matériel : toutes les colonnes sont accessibles (supervision, 30 jours, actions) et les noms ne sont plus coupés.",
      "Cybersécurité et Cloud IT : sur téléphone, les sections passent au-dessus de la liste. Les noms de solution et d'entreprise tiennent sur une ligne.",
      "Liste des campagnes : le nom et le type ont plus de place.",
    ],
  },
  {
    version: "2.0.46",
    date: "2026-11-30",
    highlights: [
      "Checkmk en temps réel : une alerte Checkmk met à jour le centre de supervision en quelques secondes. Activation, adresse, secret et script de notification dans Administration → Intégrations → Checkmk → Temps réel.",
      "Synchronisation Checkmk bien plus légère : quelques requêtes pour tout le parc au lieu de plusieurs par équipement. L'intervalle peut descendre à 2 minutes.",
      "Assistant de mapping Checkmk : il propose les correspondances entre hôtes et équipements (IP, nom, client), se valide en un clic et liste les hôtes rattachés à aucun équipement.",
      "La fiche d'un équipement propose les mêmes suggestions que l'assistant, avec leur niveau de confiance, et signale les hôtes déjà liés à un autre équipement.",
      "Onglet Supervision sans intégration : un bouton mène directement à Administration → Intégrations.",
    ],
  },
  {
    version: "2.0.45",
    date: "2026-11-30",
    highlights: [
      "Fiche d'un ordinateur ou serveur géré par RMM : nouvel onglet Actions pour agir à distance sur Windows, Linux et macOS.",
      "Lancer un script (PowerShell, cmd, bash, zsh) et voir sa sortie, redémarrer ou éteindre la machine.",
      "Voir, démarrer, arrêter et redémarrer les services ; voir les processus et en arrêter un.",
      "Installer les mises à jour en attente (sécurité seulement ou toutes) et installer ou désinstaller des logiciels (winget, apt, dnf, Homebrew).",
      "Bibliothèque de scripts partagés dans Administration → RMM → Scripts. Chaque action est tracée avec son auteur ; nouvelle permission « RMM · actions à distance ».",
      "Les onglets RMM sont aussi disponibles sur les serveurs.",
    ],
  },
  {
    version: "2.0.44",
    date: "2026-11-30",
    highlights: [
      "Agents RMM pour Linux et macOS : installation en une ligne, service systemd ou launchd, même inventaire que Windows.",
      "Synchronisation globale fiable : les agents sont étalés dans le temps et le serveur n'est plus saturé. Une demande faite pendant une synchro n'est plus perdue.",
      "Mises à jour des agents à distance sur toutes les plateformes, avec vérification d'intégrité, retour en arrière automatique et motif d'échec dans la liste des agents.",
      "L'agent Windows remonte tous les logiciels installés et les vraies mises à jour Windows en attente.",
      "L'enrôlement des agents sur les serveurs fonctionne, et une tentative ratée ne consomme plus le token.",
    ],
  },
  {
    version: "2.0.43",
    date: "2026-11-27",
    highlights: [
      "La licence Pro est vérifiée auprès du serveur Veritas. L'adresse n'est plus modifiable.",
      "La page Licence affiche le client, le statut, les agents et l'expiration.",
      "Si le serveur ne répond pas, le bail déjà importé reste utilisé.",
    ],
  },
  {
    version: "2.0.42",
    date: "2026-11-27",
    highlights: [
      "Export PDF des tâches : la première page ne montre que les indicateurs.",
      "Les cartes ne sont plus coupées en bas de page, et le pied de page reste en bas.",
      "Documents et création sont sur la même ligne. Les icônes des réseaux s’affichent, et le PDF est plus net.",
    ],
  },
  {
    version: "2.0.41",
    date: "2026-11-27",
    highlights: [
      "Olive, Miami et Windows XP : cartes d’accueil, pastilles et bascule Support suivent le thème.",
      "La recherche, les fondus de tableau et l’en-tête figé ne restent plus blancs.",
      "La colonne de gauche des fiches contact, prestataire et entreprise prend le gris du thème.",
      "Le thème classique ne change pas.",
    ],
  },
  {
    version: "2.0.40",
    date: "2026-11-27",
    highlights: [
      "Olive, Miami et Windows XP : les traits en trop sur les cartes et dans la barre latérale disparaissent.",
      "Le logo, l’avatar et le menu du compte suivent la couleur du thème choisi.",
      "Le thème classique ne change pas.",
    ],
  },
  {
    version: "2.0.39",
    date: "2026-11-26",
    highlights: [
      "Thèmes : Steam devient Olive. Miami et Windows XP s’ajoutent, en clair et en sombre.",
      "Olive, Miami et Windows XP habillent les pages, tableaux, sections et fenêtres. Le classique ne change pas.",
      "Prestataires : la note est dans un bloc de la fiche, et peut s’afficher en colonne de la liste.",
    ],
  },
  {
    version: "2.0.38",
    date: "2026-11-26",
    highlights: [
      "Thème Steam : palette olive et or, inspirée de l’interface classique.",
      "Steam clair : fenêtre kaki, champs sombres et accents or.",
      "Steam sombre : fond olive très sombre, listes grisées et texte or.",
    ],
  },
  {
    version: "2.0.37",
    date: "2026-11-26",
    highlights: [
      "Prestataires : une note peut être saisie à la création et à la modification.",
      "La note s’affiche sur la fiche, sous l’en-tête.",
    ],
  },
  {
    version: "2.0.36",
    date: "2026-11-26",
    highlights: [
      "Mon compte et Mon profil : choix entre le thème classique et le thème Steam, en clair ou en sombre.",
      "Le thème Steam habille toute l’interface : pages, menus, fenêtres et notifications.",
      "Le choix est enregistré sur le compte. Le bouton clair/sombre du menu reste disponible.",
    ],
  },
  {
    version: "2.0.35",
    date: "2026-11-25",
    highlights: [
      "Antivirus, antispam et tenant Microsoft : les statistiques sont présentées en cartes, avec un titre, un sous-titre et des indicateurs.",
      "Antivirus et antispam : Statistiques et Historique sont sur la même ligne que les actions, et le contenu apparaît en fondu.",
      "Tenant Microsoft : Licences et Utilisateurs se consultent un par un, en pleine largeur.",
      "Cartographie : une sélection multiple peut être retirée en une fois.",
      "Rapports : la synthèse à rédiger est plus lisible, et n’apparaît plus comme une carte à l’export.",
    ],
  },
  {
    version: "2.0.34",
    date: "2026-11-25",
    highlights: [
      "Rapports de supervision : sections plus lisibles, services inutilisés masqués, et plus d’espace après chaque synthèse.",
      "Infrastructure : la colonne Actions reste affichée, tout à droite. Les tableaux défilent horizontalement si besoin.",
      "Stockage : l’adresse QuickConnect s’ouvre d’un clic.",
      "Tenant Microsoft : la liste des utilisateurs défile dans le tableau.",
    ],
  },
  {
    version: "2.0.33",
    date: "2026-11-25",
    highlights: [
      "Antivirus et antispam : un onglet pour passer des statistiques à l’historique, sur chaque sous-section.",
      "Tenant Microsoft : les utilisateurs s’affichent à côté des licences, chacun avec sa recherche.",
      "Sauvegarde : Instances et Sauvegardes se consultent par onglet.",
      "Infrastructure : les filtres Checkmk quittent la barre. Recherche à gauche, actions à droite. Même disposition sur Sauvegarde, Tickets, Événements, Coffre-fort et Logs.",
      "Analyse : le clic droit sur une sélection multiple ouvre le menu. Un bouton de connexion rapide apparaît lorsqu’elle est configurée.",
    ],
  },
  {
    version: "2.0.32",
    date: "2026-11-25",
    highlights: [
      "Cartographie : seules les liaisons tracées dans l’analyse apparaissent.",
      "En redondance, le secours se place à côté du primaire, avec un trait dédié. Un équipement rattaché à la paire pointe vers le primaire.",
      "Clic gauche pour sélectionner, ou glisser pour une sélection multiple. Ctrl + clic gauche pour se déplacer dans le schéma.",
    ],
  },
  {
    version: "2.0.31",
    date: "2026-11-24",
    highlights: [
      "Centre de supervision : une seule file d’alertes, filtrée par À traiter ou En cours, sans perdre la sélection.",
      "Les critiques non prises en charge passent en premier. Critiques et Warnings filtrent toute la file.",
      "Prendre en charge, ticket, résoudre, ignorer et maintenance restent sur la ligne. Résoudre ou ignorer laisse quelques secondes pour annuler.",
      "L’historique s’ouvre en tiroir depuis la file. L’onglet Historique sert à la recherche et à la corbeille.",
    ],
  },
  {
    version: "2.0.30",
    date: "2026-11-24",
    highlights: [
      "Analyse et cartographie : export PNG et PDF paysage du schéma complet.",
      "Clic droit pour aligner la sélection, ou la disposer en grille, cercle ou ovale. Serveur physique et virtuel ont une icône différente.",
      "Une liaison se retire au clic droit, ou toutes celles de la sélection. Ctrl+clic retire un élément de la sélection multiple.",
      "Plein écran de l’analyse, avec le bandeau Ajouter un élément à droite.",
    ],
  },
  {
    version: "2.0.29",
    date: "2026-11-24",
    highlights: [
      "Cartographie : graphe réseau, nœuds regroupés par VLAN et liaisons tracées en trait plein.",
      "Le bandeau Ajouter un élément se replie pour laisser la place à la carte.",
    ],
  },
  {
    version: "2.0.28",
    date: "2026-11-24",
    highlights: [
      "Analyse d’impact : tracez un groupe (nom et couleur). Ctrl+glisser sélectionne plusieurs éléments pour les déplacer ensemble.",
      "Le lieu se choisit parmi les sites de l’entreprise. L’applicatif a une description, la baie peut porter une photo.",
      "La cartographie se crée sur une installation déjà en service. L’inventaire ne s’interrompt plus si une famille d’équipements est incomplète.",
      "Infrastructure : filtres de supervision à droite de la recherche, avec un espace sous la barre.",
    ],
  },
  {
    version: "2.0.27",
    date: "2026-11-24",
    highlights: [
      "Analyse d’impact : point de statut Checkmk (ok, avertissement, critique) et résumé du voisinage. Un clic ouvre l’alerte.",
      "Voyant d’agent en ligne ou hors ligne sur les serveurs et les postes.",
      "Liaisons proposées (hôte, paire HA, passerelle internet) à confirmer avant de les tracer.",
      "Cartographie séparée par site, et sauvegardes portées par un serveur visibles sur la carte.",
    ],
  },
  {
    version: "2.0.26",
    date: "2026-11-24",
    highlights: [
      "Fiche entreprise : analyse d’impact pour placer les équipements et tracer leurs liaisons.",
      "Les VLAN mettent en évidence le même réseau ; une liaison entre réseaux séparés est signalée et ne propage pas l’impact.",
      "Vue Cartographie, sans liaisons, classée par réseau, avec export PDF en paysage.",
      "Repère de haute disponibilité (lien principal / secours, paires pare-feu, serveur et stockage).",
    ],
  },
  {
    version: "2.0.25",
    date: "2026-11-24",
    highlights: [
      "Centre de supervision : fusion limitée à un même client, affichée comme un bloc, avec le périphérique dans « Fusionner vers ».",
      "Les alertes fusionnées ne se cochent plus en masse et se détachent depuis la colonne Actions.",
      "Maintenance en icône de plot ; diagnostic et ouverture du périphérique retirés du menu Plus. Titres d’alerte avec un tiret simple.",
    ],
  },
  {
    version: "2.0.24",
    date: "2026-11-23",
    highlights: [
      "Rapport PDF des tâches prestation : inclusion des KPI (heures, avancement, retard, répartition par assigné).",
      "Panneau droit : section Planification retirée de la vue classique.",
    ],
  },
  {
    version: "2.0.23",
    date: "2026-11-23",
    highlights: [
      "Ticket prestation : barre d’actions en haut du panneau droit (vue classique / historique / supprimer), KPI des tâches intégrés à la vue classique, boutons PDF et CSV simplifiés.",
      "Export PDF des tâches : découpe simple rétablie pour éviter une tâche par page.",
    ],
  },
  {
    version: "2.0.22",
    date: "2026-11-23",
    highlights: [
      "Rapport PDF tâches prestation : les cartes ne sont plus coupées en bas de page, et le pied de page est collé en bas de la dernière page.",
      "Supervision : fusion vers une alerte déjà listée, barre d’actions groupées sous le tableau, et correction SQL sur le lien ticket.",
    ],
  },
  {
    version: "2.0.21",
    date: "2026-11-23",
    highlights: [
      "Centre de supervision : fusion d’alertes (plusieurs enfants sur un parent / ticket) avec indicateurs de branche dans À traiter et En cours.",
      "Export PDF des tâches prestation compressé (JPEG découpé par page) pour éviter les fichiers trop volumineux.",
    ],
  },
  {
    version: "2.0.20",
    date: "2026-11-23",
    highlights: [
      "Tickets prestation : export des tâches en PDF brandé (thème Administration → Rapports) ou en CSV brut, depuis le panneau de droite.",
      "Le bouton « Créer un rapport » ne redirige plus vers le module Rapports.",
    ],
  },
  {
    version: "2.0.19",
    date: "2026-11-19",
    highlights: [
      "Rapport d’intervention : interface épurée (sans cartes imbriquées), tables opérations / matériel en lignes éditables, aperçu à droite en validation.",
      "Audit d’infrastructure : constats techniques décomposés en sous-sections (état, photos, constats ciblés) avec scroll corrigé.",
    ],
  },
  {
    version: "2.0.18",
    date: "2026-11-19",
    highlights: [
      "Fiche entreprise : scroll vertical dans les tables de périphériques (barre d’outils et pagination restent visibles).",
      "Sync RMM : message clair si l’agent est hors ligne ; inventaire agent plus résilient (collecteurs isolés, timeout WMI).",
      "Backend RMM : détection du mode d’inventaire normalisée et last_seen mis à jour au poll des commandes.",
    ],
  },
  {
    version: "2.0.17",
    date: "2026-11-19",
    highlights: [
      "Infrastructure : colonnes des tables de périphériques personnalisables (visibilité et ordre) pour chaque utilisateur, familles natives et champs personnalisés.",
      "Fiche matériel : ouverture sur Informations matériel ; la demande de sync complet n’occupe plus le contenu (indicateur dans l’en-tête et notification flottante).",
      "Portail client : le menu latéral peut se replier.",
      "Rapport d’intervention : opérations et mouvements de matériel saisis en tableaux compacts.",
    ],
  },
  {
    version: "2.0.16",
    date: "2026-11-18",
    highlights: [
      "Intégration IA : activation par fonctionnalité tickets (priorité auto, suggestion de réponse, runbook technicien).",
      "Modal IA revue (providers, section tickets, i18n) et catalogue recentré sur le support tickets.",
      "Polissage CSS des modales d’intégration et des réglages admin / formulaire entreprise.",
    ],
  },
  {
    version: "2.0.15",
    date: "2026-11-18",
    highlights: [
      "Portail client : sidebar revue (boutons bas alignés) et navigation mobile avec libellés.",
      "Mise en page responsive sur tous les menus (paddings, onglets, KPI).",
      "Tables portail (équipements, tickets, coffre, services) alignées sur le style UI kit / CRM agent.",
    ],
  },
  {
    version: "2.0.14",
    date: "2026-11-18",
    highlights: [
      "Campagnes MFA : KPIs uniformisés, tendances j-1 / j-7 / j-30, onglet Snapshots remis au propre, et pilotage Lancer / Pause / Arrêter sans restriction inutile.",
      "Modal création / édition de campagne : correctifs de crop (scroll, nav, textarea).",
      "Rapport d’intervention : builder et export PDF peaufinés (détails, opérations, signatures).",
      "Historique Agent RMM : zone de scroll dédiée pour une meilleure lecture.",
    ],
  },
  {
    version: "2.0.13",
    date: "2026-11-17",
    highlights: [
      "Agent RMM : historique des communications agent↔Veritas, score appareil en bannière haute, et détection online/offline corrigée.",
      "Fiche matériel RMM : Cybersécurité, Software & peripherals et Métriques occupent toute la hauteur de la carte.",
      "Bannière sync complet : padding et actions peaufinés ; modal collecteur mail agrandie (IMAP en premier, moins de crop).",
    ],
  },
  {
    version: "2.0.12",
    date: "2026-11-17",
    highlights: [
      "Campagnes MFA : snapshots enrichis (méthodes, phishing-resistant), stats d’adoption avant/après et rapport PDF brandé.",
      "Fiche campagne : statut en lecture seule, pilotage via actions Lancer / Pause / Arrêter.",
      "Collecte mail : modal simplifiée (messagerie + adresse + mot de passe, options avancées).",
      "Accueil : tickets ouverts attribués à l’agent (individuel ou équipe) ; panneau satisfaction tickets peaufiné.",
    ],
  },
  {
    version: "2.0.11",
    date: "2026-11-17",
    highlights: [
      "Modal résolution de ticket : correctifs d’espacement / crop, navigation Finder et fermeture circulaire alignées UiKit.",
      "Coffre-fort documents : téléchargement et prévisualisation fiabilisés (nom de fichier, Content-Disposition, contournement service worker).",
    ],
  },
  {
    version: "2.0.10",
    date: "2026-11-06",
    highlights: [
      "Listes tickets Support / Prestations : double-clic sur la poignée de colonne pour ajuster la largeur au contenu (type Excel).",
      "Vues tickets : panneau replié en rail d’icônes (sélection toujours possible).",
      "Vues support par défaut : retrait de « Tickets en retard » et « Interventions à planifier » (conservé : Tickets prioritaires).",
      "Centre de supervision : création de ticket via formulaire lié — titre, description et propriétés suivent les templates / cibles du formulaire (plus le sujet brut d’alerte).",
    ],
  },
  {
    version: "2.0.9",
    date: "2026-11-06",
    highlights: [
      "Tickets Support / Prestations : colonnes de liste redimensionnables, largeurs mémorisées.",
      "Vues tickets : filtre par section de catégorie, sections de vues repliables.",
      "Administration catégories ITIL : modales de création/édition alignées UiKit (animation, fermeture circulaire).",
      "Fiche campagne : header, onglets, fade et actions rapides alignés sur la fiche entreprise.",
    ],
  },
  {
    version: "2.0.8",
    date: "2026-11-05",
    highlights: [
      "Création de ticket unifiée (agents et portail) : type de ticket → formulaires disponibles → saisie.",
      "Formulaires support : visibilité paramétrable côté agents et/ou portail (tout le monde, entreprises, contacts) et accès public.",
      "Builder formulaires : identité en 2 colonnes, cibles ticket en liste + onglets, animations palette/canvas, switches style coffre-fort.",
      "Administration : polish des écrans (utilisateurs, notifications, login, settings, rapports) et modales alignées UiKit.",
    ],
  },
  {
    version: "2.0.7",
    date: "2026-10-30",
    highlights: [
      "Fiche matériel : maintenance visible dans le header, heartbeat RMM en sous-titre, associations sans débordement.",
      "Agent RMM & Supervision : boards alignés sur Métriques (cartes arrondies, dark mode, scroll), sans cartes imbriquées.",
      "Informations matériel allégées : note et score RMM déplacés vers la Synthèse RMM ; menu réordonné.",
      "Supervision : sous-onglets style Agent RMM, « Synthèse » à la place de Main, événements uniquement dans Historique.",
    ],
  },
  {
    version: "2.0.6",
    date: "2026-10-30",
    highlights: [
      "Performance : navigation et fiches nettement plus fluides (chargement différé des onglets, sync URL, persist onglets/scroll sans figer l’UI).",
      "Barre d’onglets : regroupement automatique avant tout débordement, plus jamais de scrollbar.",
      "Coffre entreprise, vues antivirus/antispam et fiches job / instance enrichis ; documents enregistrés côté rapports.",
      "Inventaire, planning, services MSP et listes CRM : polish UI et chargements allégés.",
    ],
  },
  {
    version: "2.0.5",
    date: "2026-10-28",
    highlights: [
      "Export HTML : alignement des icônes (familles / Sain / chips) et titres de section à gauche.",
      "Rapports Supervision / Sauvegardes / Services : compatibilité dark mode (tables, badges, chips, KPI).",
    ],
  },
  {
    version: "2.0.4",
    date: "2026-10-28",
    highlights: [
      "Exports HTML reconstruits : 3 rapports distincts (Supervision, Sauvegardes, Services) alignés sur les onglets, header/footer conservés.",
      "Export : icônes des familles et statut « Sain » corrigés (visibilité et alignement).",
    ],
  },
  {
    version: "2.0.3",
    date: "2026-10-28",
    highlights: [
      "Rapports de supervision : synthèses éditables (mise en forme + IA) pour Supervision et Sauvegardes, espacements unifiés.",
      "Onglet Services : structure KPI → synthèse → détail par service (Microsoft 365, antispam, antivirus), tables arrondies.",
      "Header builder : actions Synchroniser / Exporter / Enregistrer en boutons circulaires à icônes animées.",
      "Modal d’enregistrement allégé (une seule vue, nom + visibilité), refus des noms déjà utilisés, bouton fermer circulaire.",
    ],
  },
  {
    version: "2.0.2",
    date: "2026-10-27",
    highlights: [
      "Rapports de supervision : tables arrondies avec fondu haut/bas, fade au changement d’étape, colonnes et dates en français.",
      "Tenant Microsoft (Office 365) dans le builder : une carte, onglets animés, KPI plats, recherche et tables unifiées.",
      "Modal CheckMK et panneau commentaires du builder modernisés ; tickets équipement cliquables avec modal dédié.",
      "Sauvegarde / jobs : libellés de statut clarifiés ; cartographie et aperçu sauvegarde entreprise peaufinés.",
      "Fiches contact, matériel et planning : polish UI (modals, documents, préselection matériel).",
    ],
  },
  {
    version: "2.0.1",
    date: "2026-10-27",
    highlights: [
      "Fiche matériel : navigation RMM / Supervision aplatie, fade des sous-sections, aside Associations avec mapping CheckMK.",
      "Fiche matériel : menu « plus » en portal (plus de découpe), section Maintenance aérée, typo IP/VLAN unifiée.",
      "Modals maintenance et ajout de document alignés sur le style Enterprise (animations, icônes animées, hauteur adaptée).",
      "Planning : préselection automatique du matériel lié quand on planifie depuis une fiche.",
      "Documents et activité : placeholder recherche « Rechercher » ; plage personnalisée sans décalage de layout.",
    ],
  },
  {
    version: "2.0.0",
    date: "2026-10-27",
    highlights: [
      "Version majeure 2.0.0 — refonte UX des hubs Documents, rapports de supervision et vues tickets.",
      "Coffre / Documents : filtre type en pastilles, visibilité en icônes œil, dates avec heure, édition de masse reconstruite.",
      "Rapports supervision : sujets par catégories (on/off), retour wizard vers l’étape client, Entra ID + modules bientôt (SSL, Licences, Google Workspace).",
      "Modals confirmation et sync rapport : style plat thématisé, en-tête compact et animations progressives.",
      "Écrans de disponibilité : greyscale + melting face ; écrans indisponibles plus clairs.",
      "Tickets Support / Prestations : vues personnalisées enrichies (overrides builtin, règles SQL), listes et modals de vues modernisés.",
      "Fiches contact et prestataire alignées ; boot gate pages et polish sidebar / UiKit.",
    ],
  },
  {
    version: "1.0.101",
    date: "2026-10-15",
    highlights: [
      "Tickets support : correction de l’écran blanc (variable isReadOnly lue trop tôt au montage).",
      "Tickets support et prestation : glisser-déposer depuis l’Explorateur (docs, e-mails .eml/.msg, ZIP, etc.).",
      "Zone de dépôt élargie à toute la discussion ; documents de tâches prestation aussi.",
    ],
  },
  {
    version: "1.0.100",
    date: "2026-10-15",
    highlights: [
      "Notifications : les tickets prestation s’ouvrent sur la bonne page (/sales) au lieu du détail support.",
      "Correction de l’écran blanc au clic notif (dépendance circulaire prise en main distante / journal matériel).",
    ],
  },
  {
    version: "1.0.99",
    date: "2026-10-15",
    highlights: [
      "Administration SLA : horaires toujours éditables, heures travaillées / semaine, décompte SLA en temps ouvré.",
      "Prestations : stats tâches exprimées en jours selon la journée standard (heures / semaine).",
      "Inventaire matériel et fiche entreprise : colonnes RMM (pastille) et Version agent.",
      "Notifications tickets : ouverture via le numéro de ticket (URL correcte).",
    ],
  },
  {
    version: "1.0.98",
    date: "2026-10-14",
    highlights: [
      "Campagnes : suppression via un vrai modal de confirmation ; liste rafraîchie après création / édition / suppression.",
      "Fiche périphérique : notes remises dans la colonne droite, avec espacement sous le titre de section.",
      "Liste matériel (ordinateurs) : colonne RMM avec pastille verte (agent installé) ou grise (absent).",
      "Administration RMM · Agents : mise à jour par sélection, par entreprise ou par vague.",
    ],
  },
  {
    version: "1.0.97",
    date: "2026-10-14",
    highlights: [
      "Tickets : correction de l’écran blanc dû à une dépendance circulaire des formulaires équipement.",
      "Prise en main à distance serveur : journalisation chargée à la demande pour éviter les cycles d’import.",
    ],
  },
  {
    version: "1.0.96",
    date: "2026-10-14",
    highlights: [
      "Tickets : mention @agent ou @équipe dans une réponse, avec notification in-app aux personnes concernées.",
      "Campagnes : correction de la liste globale vide (campagnes clients à nouveau visibles).",
    ],
  },
  {
    version: "1.0.95",
    date: "2026-10-14",
    highlights: [
      "Instance sauvegarde / jobs : les jobs non synchronisés s’affichent en « En attente » au lieu d’« Error ».",
      "Tickets prestation : à l’upload d’un document de tâche, option coffre-fort client et visibilité portail.",
    ],
  },
  {
    version: "1.0.94",
    date: "2026-10-14",
    highlights: [
      "Tickets : images collées dans une réponse restent à leur place dans le message publié.",
      "Tickets : correction de l’affichage « -> » (plus de « -&gt; ») dans les messages postés.",
      "Tickets : suppression du cadenas en double / superposé sur les réponses internes.",
      "Fiche périphérique : onglets regroupés (Informations, Activité–Documents–Logs, RMM, Supervision) et Synthèse RMM enrichie (CPU, mémoire, stockage, réseau).",
      "Fiche périphérique : mise en page densifiée, note appareil dans le hero, états vides unifiés.",
      "Journal d’activité : bouton Purge déplacé dans la barre d’outils (à droite de la recherche).",
    ],
  },
  {
    version: "1.0.93",
    date: "2026-10-13",
    highlights: [
      "Fiche campagne MFA : layout 3 colonnes (propriétés type ticket, onglets, actions rapides).",
      "Gestion unifiée : création des phases, planning/assignations et suivi du temps passé.",
      "Nouvel onglet Documents pour la documentation portail client ; checklist et notes retirées de Gestion.",
      "KPIs Microsoft Security sur une ligne, adoption j-1, et dropdown d’assignation des phases corrigé.",
      "Fiche périphérique : états vides unifiés sur les panneaux (notes, docs, supervision, etc.).",
    ],
  },
  {
    version: "1.0.92",
    date: "2026-10-13",
    highlights: [
      "Fiche périphérique : Synthèse et Informations matériel en onglets dédiés (Dashboard retiré).",
      "Activité : statistiques à gauche, événements liés à droite ; Documents : glisser-déposer ; Logs en table pleine hauteur.",
      "Supervision Main : header CheckMK clarifié (identité hôte + KPIs Santé / Disponibilité / Événements).",
      "Journal d’activité ajouté aux fiches entreprise, contact et prestataire, avec plus d’actions tracées.",
    ],
  },
  {
    version: "1.0.91",
    date: "2026-10-13",
    highlights: [
      "Fiche entreprise : client en onboarding avec badge et header teinté, comme un périphérique en maintenance.",
    ],
  },
  {
    version: "1.0.90",
    date: "2026-10-13",
    highlights: [
      "Fiche périphérique : onglets réordonnés (Dashboard, Supervision, Activité, Documents, Logs).",
      "Supervision : sous-onglets Main / Historique ; Historique retiré de la barre principale.",
      "Vue d’ensemble : Synthèse et Informations matériel en pleine hauteur ; libellés clarifiés.",
      "Actions rapides : prise en main à distance et QuickConnect en tête ; bouton événement retiré de la carte événements liés.",
    ],
  },
  {
    version: "1.0.89",
    date: "2026-10-13",
    highlights: [
      "Fiche périphérique : toutes les cartes des onglets alignées sur le style du Journal d’activité (typo, en-têtes, ombres).",
    ],
  },
  {
    version: "1.0.88",
    date: "2026-10-13",
    highlights: [
      "Fiche périphérique : vue d’ensemble densifiée (cartes seules, sans cadre Fiche matériel) pour tenir sans scroll.",
      "Nouvel onglet Historique : alertes récentes et périodes de maintenance côte à côte.",
      "Colonne droite périphérique : styles strictement alignés sur les fiches entreprise / contact.",
    ],
  },
  {
    version: "1.0.87",
    date: "2026-10-12",
    highlights: [
      "Fiche périphérique : onglets en pleine hauteur, colonne droite type CRM, notes dans la sidebar.",
      "Vue d’ensemble périphérique : sous-onglets Fiche / RMM / Supervision selon le suivi.",
      "Activité périphérique : Interventions, Maintenance et Métriques séparés pour mieux tenir en hauteur.",
      "Fiches entreprise / contact : cache et onglets plus stables à la navigation.",
      "Documents périphérique : état vide aligné sur celui des tickets de l’accueil.",
    ],
  },
  {
    version: "1.0.86",
    date: "2026-10-12",
    highlights: ["Fiche entreprise : espacement sous l’en-tête de la section Notes."],
  },
  {
    version: "1.0.85",
    date: "2026-10-12",
    highlights: [
      "Supervision : panneau maintenance enrichi (entreprise, icônes, recherche, tri par date).",
      "Fiche / sites équipement : cône de maintenance, motif visible, tooltip clarifié.",
      "Coffre-fort entreprise : renommage à l’ajout/édition et colonne Description.",
    ],
  },
  {
    version: "1.0.84",
    date: "2026-10-12",
    highlights: [
      "Fiche périphérique : historique de maintenance dans la colonne RMM, KPIs CheckMK condensés.",
      "Matériel : colonne OS au filtre Serveurs / Ordinateurs ; filtres, page et scroll mémorisés à la navigation.",
      "Correction du saut de colonnes des tableaux (scrollbar) et de l’historique de maintenance.",
    ],
  },
  {
    version: "1.0.83",
    date: "2026-10-12",
    highlights: [
      "Fiche périphérique : historique des périodes de maintenance.",
      "Tickets support / prestations : URLs avec le numéro (#1042) au lieu de l’UUID.",
      "Vue d’ensemble : cartes RMM d’un côté, supervision CheckMK de l’autre.",
      "Correction du mapping CheckMK pour les serveurs (enregistrement et suppression).",
    ],
  },
  {
    version: "1.0.82",
    date: "2026-10-12",
    highlights: [
      "Centre de supervision : lien Ticket #… depuis le statut d’une alerte liée.",
      "Centre de supervision : clic sur le périphérique (à traiter / en cours / en attente) ouvre la fiche ; le reste de la ligne ne navigue plus.",
      "Historique : timeline avec lien vers le ticket associé et son numéro.",
    ],
  },
  {
    version: "1.0.81",
    date: "2026-10-12",
    highlights: [
      "Fiche entreprise : signal fort pour les clients inactifs (bandeau, header teinté, badge renforcé).",
    ],
  },
  {
    version: "1.0.80",
    date: "2026-10-12",
    highlights: [
      "Centre de supervision : panneau maintenance affiche aussi les maintenances par service.",
      "Centre de supervision : clic molette sur une alerte ouvre la fiche périphérique en nouvel onglet.",
      "Centre de supervision : correction du bouton Terminer (onglet En attente).",
    ],
  },
  {
    version: "1.0.79",
    date: "2026-10-12",
    highlights: [
      "Instance de sauvegarde : layout type antivirus (sections à gauche, contenu scrollable), sync si mapping, sans boutons Retour / Entreprise.",
    ],
  },
  {
    version: "1.0.78",
    date: "2026-10-12",
    highlights: [
      "Fiche équipement : indicateur maintenance visible (bandeau + badge), header sans crop.",
      "Supervision : vue allégée, events Centre vs CheckMK, boutons mapping/refresh retirés du bandeau.",
      "Vue d’ensemble : dates des derniers événements et type capitalisé (sans colonne statut redondante).",
      "Activité RMM : KPI CPU / RAM / Disque en 3 colonnes ; température et Windows Update retirés.",
    ],
  },
  {
    version: "1.0.77",
    date: "2026-10-12",
    highlights: [
      "Centre de supervision : correction du crash page blanche (FAMILY_COVERAGE_KEY manquant).",
    ],
  },
  {
    version: "1.0.76",
    date: "2026-10-12",
    highlights: ["Centre de supervision : correction page blanche (hauteur flex / layout ops)."],
  },
  {
    version: "1.0.75",
    date: "2026-10-12",
    highlights: [
      "Rapports intervention & audit : branding admin (couleurs plates), aperçu fidèle et téléchargement HTML.",
      "Centre de supervision : triage (ignorer, maintenance, historiser) et snapshots d’état du parc.",
      "Tickets : conversations latérales (side conversations) pour les échanges parallèles.",
      "Fiches entreprise / équipement : vue d’ensemble enrichie, skeletons et icônes client.",
      "Admin : branding login & rapports, campagnes, et nombreux raffinements UI / i18n.",
    ],
  },
  {
    version: "1.0.74",
    date: "2026-10-08",
    highlights: [
      "Accueil — Mes événements : frise horizontale 7 jours (compteurs) et carte plus compacte.",
    ],
  },
  {
    version: "1.0.73",
    date: "2026-10-08",
    highlights: [
      "Sidebar : libellés des pages visibles par défaut, avec bouton pour plier/déplier le mode icônes.",
    ],
  },
  {
    version: "1.0.72",
    date: "2026-10-08",
    highlights: [
      "Accueil : bloc Centre de supervision sous Mes événements (KPI alertes + état du parc + évolution 7 jours).",
    ],
  },
  {
    version: "1.0.71",
    date: "2026-10-08",
    highlights: [
      "Fiche entreprise — État global du parc : tous les statuts restent visibles à droite (y compris à 0).",
      "Vue d'ensemble : Alertes par priorité basées sur le statut supervision des périphériques (Critique / Warning / OK).",
      "Vue d'ensemble : évolution 7 jours alimentée uniquement par l'historique des alertes en base.",
      "Fiche entreprise : Contrats & Services en section latérale pliable (icône, libellé, Actif/Inactif).",
      "Fiche périphérique : onglet Supervision affiché dès qu'un mapping CheckMK existe (aliases FR / types mappables).",
      "Vue d'ensemble : évolution 7 jours basée sur les events/notifications CheckMK (Critique / Warning).",
    ],
  },
  {
    version: "1.0.70",
    date: "2026-10-06",
    highlights: [
      "Règles d’alertes : garantie, licence de maintenance et batterie réglables par famille de périphérique.",
      "File du centre : ces alertes n’apparaissent plus si la règle est désactivée.",
      "Recherche alertes / historique : titre, entreprise, IP, hôte et autres champs du matériel.",
    ],
  },
  {
    version: "1.0.69",
    date: "2026-10-06",
    highlights: [
      "Centre de supervision : suppression du critère « IP non renseignée » (aligné sur les règles critique / warning / sans données).",
      "Titres d’alertes corrigés (libellés FR propres, plus de textes mélangés type expirede / Since le).",
      "Cartes de statut sync / poller du centre : hauteur et style uniformisés.",
    ],
  },
  {
    version: "1.0.68",
    date: "2026-10-06",
    highlights: [
      "Centre de supervision : titres d’alertes condensés (badge sur la même ligne).",
      "Règles d’alertes : section Contrats (MSP expiré / bientôt / suspendu et licences) avec reconcile automatique.",
      "Historique : sélection multiple et actions de masse (corbeille, restauration, suppression, réouverture).",
    ],
  },
  {
    version: "1.0.67",
    date: "2026-10-05",
    highlights: [
      "Tickets et formulaires : association entreprise + lieu (site), avec champ Lieu dans les formulaires support/vente.",
      "Tableau de bord KPI : activité par famille de matériel (tickets, résolutions, catégories, alertes) filtrable par entreprise et lieu.",
      "Centre de supervision : correction du rognage des actions et du menu Suspendre masqué.",
    ],
  },
  {
    version: "1.0.66",
    date: "2026-10-05",
    highlights: [
      "Centre de supervision : indicateur de fraîcheur des données CheckMK et resync d’un hôte depuis une alerte.",
      "Mute temporaire / désactivation des alertes depuis le centre (même réglage que la fiche périphérique).",
      "Diagnostic admin d’une alerte : service, sync, règle, fingerprint et motif d’ouverture/fermeture.",
    ],
  },
  {
    version: "1.0.65",
    date: "2026-10-05",
    highlights: [
      "Centre de supervision : une alerte par service CheckMK en warning ou critique, créée à chaque sync (poller ou manuelle).",
      "Retour à OK : l’alerte disparaît automatiquement et passe en historique (résolue).",
      "Règles du centre limitées au monitoring : critique, warning et absence de données.",
    ],
  },
  {
    version: "1.0.64",
    date: "2026-10-05",
    highlights: [
      "Supervision : sync auto CheckMK réactivée selon le réglage Administration → Intégrations → CheckMK.",
      "Centre de supervision : statut du poller (actif/suspendu), dernière sync auto et dernière sync manuelle.",
      "Périphériques : correction du mapping CheckMK (démappage) et du statut actif/inactif synchronisés entre les vues.",
    ],
  },
  {
    version: "1.0.63",
    date: "2026-10-05",
    highlights: [
      "Supervision : la date des alertes reprend le last_state_change CheckMK du service (alignée sur Events & notifications).",
      "Coffre-fort documentaire : type « Facture » à la place de « Facture matériel ».",
    ],
  },
  {
    version: "1.0.62",
    date: "2026-10-02",
    highlights: [
      "Supervision : sync flotte CheckMK plus rapide (état live), anti-doublons et apparition en fondu des alertes.",
      "Fiche entreprise : filtres périphériques sans scroll (types présents uniquement) et tableau qui s’adapte à la largeur.",
      "Fiche entreprise : espacement corrigé au-dessus des carnets de crédits.",
      "Satisfaction tickets : libellés traduits ; mode aléatoire limité aux tickets support.",
    ],
  },
  {
    version: "1.0.61",
    date: "2026-10-02",
    highlights: [
      "Portail client : choix du type de déclaration (incident, demande, problème, changement) avec formulaires adaptés.",
      "Portail client : description initiale affichée avec les initiales du demandeur et le nom de l’entreprise.",
      "Tickets agent : désactivation simple du mode aléatoire (clic sur le bandeau ou le dé).",
      "Satisfaction portail : avis débloqué lorsque le ticket est clos avec une validation obsolète.",
    ],
  },
  {
    version: "1.0.60",
    date: "2026-10-02",
    highlights: [
      "Liste des tickets : colonnes Demandeur et Client sur une seule ligne avec ellipsis.",
    ],
  },
  {
    version: "1.0.59",
    date: "2026-10-02",
    highlights: [
      "Portail client : détail ticket remplit correctement l’écran ; cibles formulaire (assignés, catégorie) appliquées à la création.",
      "Tickets agent : panneau Formulaire retiré ; suggestions base de connaissances alignées sur le style des autres sections.",
    ],
  },
  {
    version: "1.0.58",
    date: "2026-10-02",
    highlights: [
      "Tickets : titre issu du formulaire corrigé ; champs redondants masqués dans le panneau Formulaire.",
      "Assignation d’équipes conservée comme équipes (sans éclater tous les membres).",
      "Matériel lié affiché en cartes pleine largeur ; menu Compte : profils repliables.",
      "Supervision : sync CheckMK manuelle uniquement ; bouton Réduire retiré du bas de la modal.",
    ],
  },
  {
    version: "1.0.57",
    date: "2026-10-01",
    highlights: [
      "Optimisation de l’UI : listes cyber et services allégées (recherche, filtres et table, sans bandes KPI).",
      "Harmonisation des barres de filtres, pagination dans les tableaux et squelettes de chargement plus cohérents.",
      "Création de tickets support : panneaux affichés progressivement selon le formulaire choisi.",
      "Supervision : recherche/filtres type entreprises, libellés d’expiration corrigés et polish de l’historique.",
      "Polish général des fiches entreprises, contacts, prestataires et accueil.",
    ],
  },
  {
    version: "1.0.56",
    date: "2026-10-01",
    highlights: [
      "Centre de supervision : la colonne Entreprise affiche bien le client rattaché au périphérique.",
      "Sync globale : modal réductible, barre de progression dans l’en-tête, alertes qui apparaissent en direct avec animation.",
      "Historique : réouverture des alertes « Ticket associé », chevron pour déplier la timeline, corbeille (restaurer / supprimer définitivement).",
    ],
  },
  {
    version: "1.0.55",
    date: "2026-10-01",
    highlights: [
      "Fiche RMM · Général : les cartes d’infos (facturation, identité, champs perso) s’affichent sur une même ligne (3 par rangée).",
    ],
  },
  {
    version: "1.0.54",
    date: "2026-09-30",
    highlights: [
      "Supervision → ticket support : le préremplissage formulaire n’est plus effacé par la synchronisation d’URL.",
    ],
  },
  {
    version: "1.0.53",
    date: "2026-09-30",
    highlights: [
      "Supervision : préremplissage objet / description du formulaire support depuis une alerte (plus d’écrasement au chargement).",
      "Fiche RMM · Général : infos regroupées en cartes (facturation, identité, champs perso) + CPU / RAM / stockage avec jauges.",
      "Icônes CPU / RAM / stockage plus lisibles, dans le style habituels des fiches RMM.",
    ],
  },
  {
    version: "1.0.52",
    date: "2026-09-30",
    highlights: [
      "Notifications admin : le contenu email (sujet / corps) se sauvegarde correctement à nouveau.",
      "Aperçu email : envoi avec l’adresse expéditeur des paramètres généraux SMTP.",
    ],
  },
  {
    version: "1.0.51",
    date: "2026-09-30",
    highlights: [
      "Coffre-fort documentaire : arborescence, déplacement de dossiers/documents, renommage, et visibilité portail (dossier ou document).",
      "Fiche entreprise : un seul squelette de chargement sur la carte ; coffre-fort en explorateur plus clair.",
      "Équipements : défilement horizontal des périphériques, pagination par 50, en-tête de fiche aligné contacts / entreprises.",
      "RMM : marque, modèle, numéro de série et type d’ordinateur mieux remontés (agent + inventaire).",
    ],
  },
  {
    version: "1.0.50",
    date: "2026-09-30",
    highlights: [
      "Création presta / installation : plus de champs génériques (sujet, matériel hors formulaire) ; détails uniquement via le formulaire sélectionné.",
    ],
  },
  {
    version: "1.0.49",
    date: "2026-09-30",
    highlights: [
      "Formulaires : champ Oui / Non traduit avec preview ; pièces jointes en zone glisser-déposer.",
      "Champ Contact configurable : filtrer par entreprise, agents ou profils d’agents.",
      "Création ticket support : formulaires obligatoires (plus de champs génériques) ; prefill supervision sans saut d’écran.",
      "Centre de supervision : action directe Ticket Support sur une alerte (plus de choix événement / presta).",
    ],
  },
  {
    version: "1.0.48",
    date: "2026-09-30",
    highlights: [
      "Fiche poste RMM : onglets Général, Cybersécurité et Software refaits en bandes denses ; applications en table scrollable.",
      "Formulaires support : champ Matériel / périphérique ; côté portail, entreprises et équipements limités au client.",
      "Création de ticket : avec formulaires, seuls les champs du formulaire (plus de sujet / description / documents hors form).",
      "Règles de supervision : choix du formulaire support et mapping objet / description pour les tickets créés depuis le centre.",
    ],
  },
  {
    version: "1.0.47",
    date: "2026-09-30",
    highlights: [
      "Fiche poste RMM : onglets Général / Cybersécurité / Software reconstruits (contenu réaffiché, grille plus dense).",
      "Centre de supervision : synchronisation CheckMK globale à la demande, avec modal de progression.",
    ],
  },
  {
    version: "1.0.46",
    date: "2026-09-30",
    highlights: [
      "Fiche poste RMM : onglets Général, Cybersécurité et Software plus condensés, typo allégée, hauteur d’écran mieux utilisée.",
      "Métriques Activité : mesure CPU plus fiable (agent 1.0.14) — fin des historiques à 0 % dus à WMI.",
    ],
  },
  {
    version: "1.0.45",
    date: "2026-09-30",
    highlights: [
      "CheckMK : option pour accepter les certificats TLS auto-signés (connexion lab / monitoring interne).",
    ],
  },
  {
    version: "1.0.44",
    date: "2026-09-29",
    highlights: [
      "Navigation plus fluide : la vérif licence ne bloque plus chaque appel API.",
      "Message de maintenance : espace jusqu’à 100, défilement corrigé sur toute la largeur, aperçu synchronisé (couleur, vitesse, espace, direction).",
    ],
  },
  {
    version: "1.0.43",
    date: "2026-09-29",
    highlights: [
      "Message de maintenance : réglage de l’espace entre deux passages du texte défilant.",
    ],
  },
  {
    version: "1.0.42",
    date: "2026-09-29",
    highlights: [
      "Administration > Notifications : liste aérée et modal de configuration en sections (activation, email, centre).",
      "Éditeur d’email : images (URL ou upload), aperçu du rendu Veritas, envoi d’un aperçu de test par mail.",
      "Fiche contact — Portail client : mise en page plus claire sur deux colonnes.",
      "Tickets clôturés : le SLA affiche le retard réel au lieu de « Exp. ».",
    ],
  },
  {
    version: "1.0.41",
    date: "2026-09-29",
    highlights: [
      "Centre de supervision : alertes Filesystem explicites (plus de Critical - /).",
      "Antivirus / Antispam : pagination et recherche sur les tableaux détail ; sync globale alignée sur la page détail.",
      "Mapping CheckMK : fenêtre plus grande et aérée, filtres famille sur une seule ligne.",
    ],
  },
  {
    version: "1.0.40",
    date: "2026-09-28",
    highlights: [
      "Inventaire périphériques : recherche et filtre par famille (stockage, serveurs, etc.) dans le panneau latéral.",
    ],
  },
  {
    version: "1.0.39",
    date: "2026-09-28",
    highlights: [
      "Antispam Mail in Black : licences plus plafonnées à 20 ; statut et date d’expiration mieux récupérés (resync recommandée).",
      "KPI : filtre 12 mois / Tout corrigé (plus de zéros) ; volume des tickets redessiné ; cockpit Périphériques stable sur « Tout ».",
      "Fiches entreprise et contact : onglets centrés, cartographie / périphériques et portail contact condensé.",
    ],
  },
  {
    version: "1.0.38",
    date: "2026-09-28",
    highlights: [
      "Centre de supervision : pagination Alertes/Historique et libellés d’alertes explicites (ex. Warning - Filesystem E:/).",
      "Certificats SSL : le port des URL (ex. :7002) est respecté — plus de jours de renouvellement erronés.",
      "Coffre-fort documentaire : accents correctement affichés dans les noms de fichiers.",
      "Planning : le calendrier ne passe plus au-dessus de la barre de recherche au scroll.",
      "Cybersécurité / Cloud IT & Services : 50 lignes par page par défaut ; multi-profils agents et améliorations tickets / cartographie.",
    ],
  },
  {
    version: "1.0.37",
    date: "2026-09-24",
    highlights: [
      "Mail in Black : choix de l’URL (portail partenaire ou instance dédiée) avec région et n° d’instance (mibc-fr, mibc-en, autre) — Admin Intégrations et antispam entreprise.",
    ],
  },
  {
    version: "1.0.36",
    date: "2026-09-22",
    highlights: [
      "Centre de supervision : alertes CheckMK avec le détail du service (ex. Warning - Memory), lignes de règles cliquables et barre d’enregistrement simplifiée.",
      "Tickets support : résolution possible sans validation client (clôture immédiate).",
      "Prestations : la vue Mes tickets n’affiche plus que les tickets ouverts.",
      "Admin : catalogue Solutions en deux colonnes ; aperçu page de connexion en pleine hauteur.",
    ],
  },
  {
    version: "1.0.35",
    date: "2026-09-22",
    highlights: [
      "Page de connexion : en mode Flux, logo/titre en haut et points forts + HTML collés en bas du panneau gauche.",
      "Admin → Page de connexion : aperçu et libellés mis à jour pour ce layout « footer en bas ».",
    ],
  },
  {
    version: "1.0.34",
    date: "2026-09-22",
    highlights: [
      "Centre de supervision : les règles d’alerte se sauvegardent correctement et sont communes à tous les utilisateurs.",
      "Correctif d’affichage du toggle TLS dans le modal de lien UniFi (entreprise).",
    ],
  },
  {
    version: "1.0.33",
    date: "2026-09-21",
    highlights: [
      "Admin → Page de connexion : mode Canvas pour placer titre, sous-titre, points forts, HTML et formulaire au pixel près (agent & client), avec glisser-déposer dans l’aperçu.",
      "Admin → Intégrations → Checkmk : section Surveillance soignée (titre en capitales, sous-titre, stepper d’intervalle), texte « minimum 5 minutes » retiré.",
    ],
  },
  {
    version: "1.0.32",
    date: "2026-09-21",
    highlights: [
      "Super Admin / Administrateur : reconnaissance correcte (onglet Règles supervision, suppression en masse des tickets Support).",
      "Supervision : plus de création automatique de tickets Support — uniquement via l’action manuelle.",
      "Admin → Page de connexion : layout 2 colonnes avec aperçu live (typo), sections pliables et champs mieux espacés.",
    ],
  },
  {
    version: "1.0.31",
    date: "2026-09-21",
    highlights: [
      "Centre de supervision : KPI couverture en pleine largeur, ordre Firewall → Routeur → Serveur → Stockage → Switch → Borne Wi‑Fi.",
      "Internet et TOIP retirés des KPI et des alertes du centre de supervision.",
    ],
  },
  {
    version: "1.0.30",
    date: "2026-09-21",
    highlights: [
      "Centre de supervision : icône de sévérité / domaine à gauche de chaque alerte (file et historique).",
      "KPI de couverture et filtres de sévérité : teintes grises plus discrètes.",
      "CheckMK : correctif sync (import evaluateMonitoringAlert manquant → erreur 500).",
    ],
  },
  {
    version: "1.0.29",
    date: "2026-09-21",
    highlights: [
      "Page de connexion (agent & client) : blocs HTML (ex. boutons de téléchargement), typographie avancée et options de positionnement.",
    ],
  },
  {
    version: "1.0.28",
    date: "2026-09-21",
    highlights: [
      "Centre de supervision : KPI de couverture en cartes pleine largeur, limitées aux familles surveillables CheckMK (sans ENI, projecteurs, etc.).",
    ],
  },
  {
    version: "1.0.27",
    date: "2026-09-21",
    highlights: [
      "CheckMK : les hôtes DOWN / UNREACHABLE remontent correctement en critique dans le centre de supervision.",
      "Actualiser CheckMK : sync forcée complète (fenêtre 90 j), historique events plafonné, toast succès/échec.",
      "Inventaire : statut « pas de données » distinct du faux « ok » pour les équipements mappés sans sync.",
    ],
  },
  {
    version: "1.0.26",
    date: "2026-09-21",
    highlights: [
      "CheckMK (Admin → Intégrations) : intervalle de rafraîchissement configurable dès 5 min, suspension de la sync auto et de la surveillance.",
      "Supervision : poller d’alertes cadencé sur cet intervalle ; sync obsolète remonte en « pas de données » ; critère no_data réactivé.",
      "Fiche équipement : lien cliquable vers l’entreprise (clic molette pour ouvrir en arrière-plan).",
      "Inventaire périphériques : clic molette ouvre la fiche en arrière-plan.",
    ],
  },
  {
    version: "1.0.25",
    date: "2026-09-21",
    highlights: [
      "Tags périphériques : catalogue dédié (séparé des tags clients/contacts), édition sur la fiche et filtre inventaire.",
      "Alertes supervision : activées par défaut sur tous les périphériques ; icône distincte de la cloche d’abonnement.",
      "Centre de supervision : KPI de couverture par famille (supervisés / total) au-dessus de la table d’alertes.",
    ],
  },
  {
    version: "1.0.24",
    date: "2026-09-18",
    highlights: [
      "Cloud IT · Tenant Microsoft : pagination et tri de l’onglet Utilisateurs nettement plus rapides sur les gros volumes.",
    ],
  },
  {
    version: "1.0.23",
    date: "2026-09-18",
    highlights: [
      "Correctif critique : le backend redémarre (export UniFi listCarrierSubscribers manquant → 502).",
      "Plus de faux assistant d’installation : écran dédié si API ou base de données injoignable.",
      "La configuration initiale ne s’affiche que lorsque l’installation est réellement incomplète.",
    ],
  },
  {
    version: "1.0.22",
    date: "2026-09-18",
    highlights: [
      "UniFi : choix tenant global (Site Manager) ou dédié (Network API / UDM) par entreprise.",
      "Import matériel UniFi depuis le tenant choisi (fiche entreprise et ajout d’équipement).",
      "Schéma et API client UniFi étendus pour les credentials Network dédiés (chiffrement).",
    ],
  },
  {
    version: "1.0.21",
    date: "2026-09-17",
    highlights: [
      "Admin → Rapports : personnalisation avancée de l’identité et de l’apparence (polices, couleurs header/footer, tailles) avec aperçu en direct.",
      "Exports HTML : mise en forme renforcée (titres, cartes KPI Vue d’ensemble, sections, synthèse, points à surveiller).",
      "UniFi : correctif de l’import matériel vide après liaison d’un site (fallback Site Manager, classification Network, filtre site).",
      "NDD OVH : correctif du refresh « Unable to save NDD » (UUID / item_key).",
    ],
  },
  {
    version: "1.0.20",
    date: "2026-09-17",
    highlights: [
      "Intégration UniFi (Site Manager, Network, Carrier Fabric) : tenant global en Admin, lien host/site par entreprise, import switches / gateways / bornes Wi‑Fi.",
      "Rapports : assistant de création simplifié (listes client/type) ; section « Derniers rapports » retirée des pages.",
      "Supervision CheckMK : remontée correcte des hôtes critical/warning (unwrap d’état + host_details) et réouverture d’alertes résolues.",
      "Admin & auth : onglets sticky, branding login (fond panneau droit), fiches profil/permissions allégées, crédits tickets prestation.",
    ],
  },
  {
    version: "1.0.19",
    date: "2026-09-17",
    highlights: [
      "Coffre documentaire client : création et navigation de dossiers sur la fiche entreprise.",
      "Rapports de supervision : modal d’enregistrement revue ; archivage en dossier avec les 3 HTML (plus de ZIP) ; correction du 413 à l’enregistrement.",
      "Inventaire périphériques : correction du chargement (mappings CheckMK sur tables sans colonnes dédiées).",
    ],
  },
  {
    version: "1.0.18",
    date: "2026-09-17",
    highlights: [
      "Base de connaissances : modal dossier en panneau latéral avec sélecteur d’icône, drag & drop des collections et articles (réordonner / déplacer).",
      "Base de connaissances : bouton emoji retiré à côté du « + » dans COLLECTIONS.",
      "Rapports de supervision : archivage du ZIP dans le coffre client corrigé après génération.",
    ],
  },
  {
    version: "1.0.17",
    date: "2026-09-17",
    highlights: [
      "Rapports de supervision : parcours latéral et typographie allégés, synthèses pleine largeur, natures d’alertes, cartes cyber/cloud, licences M365 nommées et libellé Mailinblack corrigé.",
      "Tickets prestation : onglets Formulaire/Tâches/Discussion, panneau droit repliable, to-dos avec périphérique, documents et crédits.",
      "Supervision : voyants inventaire alignés CheckMK et centre de supervision qui remonte bien les alertes mappées.",
      "Base de connaissances : création de dossier depuis le « + », passage lecture → édition, modal emojis revue.",
    ],
  },
  {
    version: "1.0.16",
    date: "2026-09-16",
    highlights: [
      "Base de connaissances : menu latéral type Outline, emojis personnalisés (:nom:) pour articles, titres et icônes de page.",
      "Tickets : suivis en bulles cadrées (style GLPI) côté agent et portail client.",
      "Rapports : fiche entreprise plus fine à la création (contrat, lieux, périphériques, antivirus, antispam, NDD, tenant Microsoft, SSL, abonnements, campagnes).",
      "Documents : filtre entreprise en champ de suggestion (plus de liste complète d’un coup).",
    ],
  },
  {
    version: "1.0.15",
    date: "2026-09-16",
    highlights: [
      "Abonnements : cloche sur fiches entreprise/contact/périphérique, gestion dans Mon profil, notifications in-app/email via le pipeline existant.",
      "Statut actif/inactif unifié (pastille verte/grise) sur les listes et fiches entreprise, contact et prestataire.",
      "Lieux entreprise : renommer un lieu met à jour les périphériques rattachés (plus d'ancien nom orphelin).",
      "Injection : un agent avec le droit Injection peut charger les familles custom sans le droit Familles matériel.",
    ],
  },
  {
    version: "1.0.14",
    date: "2026-09-09",
    highlights: [
      "Bitdefender GravityZone : pagination complète de getAccountsList (au-delà des 30 premiers comptes) pour lister toutes les sociétés.",
    ],
  },
  {
    version: "1.0.13",
    date: "2026-09-09",
    highlights: [
      "Tables périphériques : les sections de familles custom ne s'affichent plus comme colonnes (titres de regroupement uniquement).",
    ],
  },
  {
    version: "1.0.12",
    date: "2026-09-09",
    highlights: [
      "Fiche équipement : champs Oui/Non affichés en libellé traduit (plus true/false).",
      "Édition équipement custom : correctif du reset intempestif du formulaire pendant la saisie.",
    ],
  },
  {
    version: "1.0.11",
    date: "2026-09-09",
    highlights: [
      "Injection CSV : détection d'encodage (UTF-8 / Windows-1252) pour afficher correctement les accents dans l'aperçu et à l'import.",
    ],
  },
  {
    version: "1.0.10",
    date: "2026-09-09",
    highlights: [
      "Familles matériel (admin) : regroupement des champs du formulaire par sections, repris sur la fiche équipement et à l'édition.",
    ],
  },
  {
    version: "1.0.9",
    date: "2026-09-09",
    highlights: [
      "Correctif : résolution avec validation client (erreur 500) — contrainte d'unicité ticket manquante sur certaines bases.",
    ],
  },
  {
    version: "1.0.8",
    date: "2026-09-09",
    highlights: [
      "Réponse ticket : collage d'image en miniature dans l'éditeur, envoi corrigé (sans trombone), aperçu agrandi au clic.",
      "Listes tickets : la colonne Étiquettes se sauvegarde correctement dans le sélecteur de colonnes.",
      "Tickets prestation : journal d'activité lors de l'édition des champs du formulaire.",
    ],
  },
  {
    version: "1.0.7",
    date: "2026-09-08",
    highlights: [
      "Tickets prestation : champs liés du formulaire (entreprise, contact) cliquables ; téléphone et e-mail du contact pour appeler ou écrire depuis le ticket.",
      "Onglet Formulaire : édition des champs renseignés avec enregistrement (fichiers joints en lecture seule).",
      "Listes tickets (services et support) : nouvelle colonne Étiquettes avec pastilles colorées, export CSV et sélecteur de colonnes.",
    ],
  },
  {
    version: "1.0.6",
    date: "2026-09-07",
    highlights: [
      "Module Prestataires : liste, fiche, multi-contacts, favoris, rattachement depuis une entreprise, et permissions Agents → Permissions.",
      "Side conversation ticket : cible « Prestataire externe » avec sélection du prestataire/contact et préremplissage destinataire/copie.",
      "Menu : disposition horizontale (barre du haut) configurable dans Mon compte, avec tooltips, séparateurs et avatar corrigés.",
      "IA : suggestion de priorité automatique à la création/édition de ticket, et libellés admin des fonctions IA clarifiés.",
      "Administration générale : carte Support/Knowledge Base retirée ; guide Premiers pas en pleine largeur.",
    ],
  },
  {
    version: "1.0.5",
    date: "2026-09-07",
    highlights: [
      "Formulaires support : création/édition en admin, utilisation à la création de ticket et page publique avec captcha.",
      "Création presta : ordre des champs respecté (dont texte long), listes agents/entreprises/contacts en mode recherche, infos commerciales retirées du formulaire fixe.",
      "Administration : onglets Catégories (support et services) en deux colonnes pour voir sections et catégories ensemble.",
      "Correctif build frontend : import du panneau de satisfaction clients aligné sur l'API.",
    ],
  },
  {
    version: "1.0.4",
    date: "2026-09-07",
    highlights: [
      "Tickets prestation/installation : décompte des crédits entreprise au niveau du ticket ou à la clôture d'une tâche.",
      "Fiche entreprise / Administration : correction du modal de création de carnets qui se réinitialisait, et affichage fiable des carnets après création.",
      "Statut des carnets (dates) corrigé pour le listing et le décompte depuis les tickets support et prestation.",
    ],
  },
  {
    version: "1.0.3",
    date: "2026-09-04",
    highlights: [
      "Création d'une demande prestation/installation : header aligné sur les autres pages et champ Sujet optionnel (sinon titre généré automatiquement).",
      "Tickets prestation : les assignés et suiveurs affichent désormais les noms pour tous les profils ; les agents peuvent assigner des collaborateurs sur les todos.",
      "Todos prestation : assignation multi-agents, date de planning optionnelle, liaison périphérique synchronisée avec le planning.",
      "Portail client : bouton « Prendre le contrôle » (impersonation) rétabli et accessible à tous les agents.",
      "Planning : défilement de la colonne principale et vues multi-mois corrigés.",
    ],
  },
  {
    version: "1.0.2",
    date: "2026-09-03",
    highlights: [
      "Administration > Agents : les profils Administrateur et Super Admin peuvent désormais modifier un agent et lui attribuer un profil Administrateur ou Super Admin.",
      "L'attribution d'un accès administrateur reste réservée aux profils administrateurs, pour éviter toute élévation de privilèges.",
    ],
  },
  {
    version: "1.0.1",
    date: "2026-09-03",
    highlights: [
      "Fiche périphérique RMM condensée : cartes système, processeur, mémoire et stockage plus compactes.",
      "Création d'un ticket support depuis le centre de supervision : contact principal, périphérique, description détaillée et catégorie « monitoring » préremplis.",
      "Onglet Supervision désormais visible par tous les profils, sans droits d'administration.",
      "Pages Mon compte et Patch notes alignées sur le header standard de l'application.",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-09-02",
    highlights: ["Version initiale de référence pour le suivi des patch notes Veritas."],
  },
];
