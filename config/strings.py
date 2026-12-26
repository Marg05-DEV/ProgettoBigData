"""
==============================================================================
CATALOGO CENTRALIZZATO DELLE STRINGHE UI & DEFINIZIONI SCIENTIFICHE (OCPM)
==============================================================================
Questo file raccoglie in un unico dizionario (`STRINGS`) tutti i testi, titoli,
etichette, tooltip informativi (ⓘ) e nomenclature scientifiche usate:
  1. Nel template HTML (`templates/index.html`) tramite Jinja2: `{{ s.chiave | safe }}`
  2. Nello script frontend (`static/app.js`) tramite `window.STRINGS.chiave` (o `STRINGS.chiave`)

Per modificare qualsiasi testo o definizione scientifica dell'applicazione:
  - Modifica il valore della chiave corrispondente in questo file e salva.
  - Ricarica la pagina nel browser (F5): `app.py` ricarica automaticamente
    questo modulo a ogni richiesta della pagina principale.
==============================================================================
"""

from typing import Dict

STRINGS: Dict[str, str] = {
    # =========================================================================
    # 0. INTESTAZIONE GLOBALE & BARRA DI NAVIGAZIONE SUPERIORE (TOPBAR)
    # =========================================================================
    "page_window_title": "OCPM Behavior Explorer — Big Data Analytics",
    "brand_logo_short": "OC",
    "brand_title": "OCPM Behavior Analytics",
    "brand_subtitle_loading": "Caricamento dataset in corso...",

    # Tab di navigazione (2 schede principali: Behaviors + Dashboard)
    "nav_tab1_label": "📋 Behaviors",
    "nav_tab2_label": "📊 Dashboard",
    "dash_sub_nav_1": "🕸️ 1. Esplorazione &amp; Relazioni",
    "dash_sub_nav_2": "🎯 2. Mappa Strategica",
    "dash_sub_nav_3": "🧩 3. Vista 3",
    "dash_sub_nav_4": "📈 4. Vista 4",
    "dash_placeholder_title": "Vista in arrivo",
    "dash_placeholder_desc": "Questa sezione della Dashboard è predisposta per nuove viste di analisi che verranno aggiunte prossimamente.",

    # Controlli globali a destra nella topbar
    "topbar_cfg_btn_tooltip": "Apri albero delle configurazioni di astrazione (γ)",
    "topbar_settings_btn": "⚙️ Setting",
    "topbar_settings_tooltip": "Impostazioni unità TC e sorgente dati",
    "topbar_unit_label": "Unità TC:",
    "topbar_unit_pretty": "Giorni / Ore / Min",
    "topbar_unit_raw": "Secondi (grezzo)",
    "topbar_data_btn": "📂 Dati",
    "loader_dataset_info_title": "Dataset Attualmente Importato",

    # =========================================================================
    # 1. PAGINA 1: SITUATION TABLE (SINISTRA) & DISTRIBUZIONE / FILTRO (DESTRA)
    # =========================================================================
    "page1_table_title": "Situation Table (PE &times; Behaviors)",
    "page1_table_info_aria": "Informazioni Situation Table",
    "page1_table_info_tooltip": (
        "Matrice booleana tra Process Execution (righe) e Behaviors estratti (colonne). "
        "Solo le colonne centrali dei Behaviors (<strong>B1..BN</strong>) scorrono orizzontalmente, "
        "mentre <strong>PE</strong> resta fissa a sinistra e i KPI (<strong>TC</strong>, <strong>S</strong>) "
        "restano fissi a destra. Clicca sull'aletta sul bordo destro per aprire o chiudere la distribuzione/filtro."
    ),
    "page1_pe_search_placeholder": "Cerca PE o ordine...",
    "page1_col_pe_header": "Process Execution (PE)",
    "page1_col_pe_tooltip": "Clicca per ordinare per Process Execution",
    "page1_col_tc_header": "TC",
    "page1_col_tc_tooltip": "Clicca per ordinare per Tempo di Completamento (TC)",
    "page1_col_s_header": "S",
    "page1_col_s_tooltip": "Clicca per ordinare per numero di Behaviors attivi (S)",
    "page1_empty_rows": "Nessuna Process Execution trovata.",
    "page1_btn_prev": "◀ Prec",
    "page1_btn_next": "Succ ▶",

    # Aletta laterale ("flap") sul bordo destro di Pagina 1
    "page1_flap_open_label": "📊 Apri Distribuzione & Filtro KPI",
    "page1_flap_close_label": "📊 Chiudi Distribuzione & Filtro",
    "page1_flap_default_label": "📊 Distribuzione &amp; Filtro KPI",
    "page1_flap_open_tooltip": "Clicca sull'aletta per aprire Distribuzione KPI & Filtro",
    "page1_flap_close_tooltip": "Clicca sull'aletta per chiudere Distribuzione KPI & Filtro",

    # Pannello destro Pagina 1: Distribuzione Behaviors per TC & 3 Fasce
    "page1_dist_title": "Distribuzione Behaviors per TC",
    "page1_dist_info_aria": "Informazioni Distribuzione Behaviors",
    "page1_dist_info_tooltip": (
        "Partiziona i Behaviors in 3 fasce (Veloci, Medi, Lenti) attorno alla media aritmetica "
        "<strong>&mu;</strong> dei loro TC medi, usando multipli della deviazione standard "
        "<strong>&sigma;</strong> (<code>&mu; &plusmn; k&middot;&sigma;</code>). "
        "Clicca su una barra o sulle card per filtrare la Lista Behaviors a fianco."
    ),
    "page1_threshold_label": "Ampiezza fascia (k·σ):",
    "page1_zone1_badge": "🟢 Zona 1 — Veloci (TC Sotto Media)",
    "page1_zone2_badge": "🟡 Zona 2 — Standard (TC In Media)",
    "page1_zone3_badge": "🔴 Zona 3 — Lenti / Colli di Bottiglia",
    "page1_zone_tc_label": "TC Medio:",
    "page1_zone_support_label": "Supporto Medio:",
    "page1_btn_select_all_zones": "Seleziona Tutte",
    "page1_btn_goto_behaviors": "📋 Vedi Lista Behaviors Filtrati ➔",

    # Etichette grafico Chart.js di Pagina 1 (usate in app.js)
    "page1_chart_density_label": "Curva KDE (Pesata sul Supporto S)",
    "page1_chart_bars_label": "N° Behaviors (clicca per filtrare)",
    "page1_chart_x_axis": "Tempo di Completamento Medio del Behavior (TC)",
    "page1_chart_y_axis": "N° Behaviors",
    "page1_chart_cut_low": "Veloci",
    "page1_chart_cut_mean": "TC Medio",
    "page1_chart_cut_high": "Lenti",

    # =========================================================================
    # 2. LISTA DEI BEHAVIORS ESTRATTI & DEFINIZIONI KPI
    # =========================================================================
    "page2_title": "📋 Lista dei Behaviors Estratti",
    "page2_info_aria": "Informazioni Lista Behaviors",
    "page2_info_tooltip": (
        "Clicca su qualsiasi riga per aprire il Pop-up con il Grafo UML, gli oggetti coinvolti e i KPI del Behavior. "
        "Puoi ordinare cliccando direttamente sulle intestazioni delle colonne, oppure spuntare fino a "
        "<strong>2 Behaviors</strong> per confrontarli fianco a fianco in una finestra dedicata."
    ),
    "page2_search_placeholder": "Cerca ID o attività...",
    "page2_btn_compare_prefix": "⚖️ Confronta",
    "page2_col_id": "Behavior",
    "page2_col_preview": "Anteprima",
    "page2_col_sequence_objects": "Sequenza Attività &amp; Oggetti Coinvolti",
    "page2_col_graph": "Grafo",
    "page2_btn_view_graph": "🔍 Vedi Grafo",
    "page2_empty_filtered": "Nessun Behavior corrisponde ai filtri selezionati.",
    "page2_hover_uml_footer_left": "Anteprima UML (nodi evento &amp; flussi oggetto)",
    "page2_hover_uml_footer_right": "Clicca la riga per aprire i dettagli →",

    # Definizioni scientifiche dei 4 KPI nelle intestazioni di colonna (Pagina 2 & Pop-up)
    "kpi_s_symbol": "S",
    "kpi_s_tooltip": (
        "<strong>Supporto (S)</strong>: numero e percentuale di Process Execution in cui il Behavior si verifica."
    ),
    "kpi_tc_symbol": "TC",
    "kpi_tc_tooltip": (
        "<strong>Tempo di Completamento (TC)</strong>: durata media delle Process Execution in cui il Behavior è presente."
    ),
    "kpi_tc_comp_tooltip": (
        "<strong>TC Complementare (<span class=\"kpi-overline\">TC</span>)</strong>: durata media delle Process Execution "
        "in cui il Behavior <em>non</em> è presente."
    ),
    "kpi_impact_tooltip": (
        "<strong>Impatto su TC (<span class=\"kpi-overline\">TC</span> &minus; TC)</strong>: differenza tra il tempo senza "
        "il Behavior e quello con il Behavior. Positivo (verde) = velocizza; negativo (rosso) = rallenta."
    ),

    # Badge di zona e impatto nelle righe della tabella (usati in app.js)
    "badge_zone_low": "🟢 Veloce",
    "badge_zone_mid": "🟡 Medio",
    "badge_zone_high": "🔴 Lento",
    "impact_faster_prefix": "⚡ Velocizza",
    "impact_slower_prefix": "🐢 Rallenta",
    "impact_neutral": "Neutro",

    # =========================================================================
    # 3. PAGINA 3: MAPPA VISIVA & RELAZIONI TRA BEHAVIORS (GRAFO FOCALE + BOLLE)
    # =========================================================================
    "page3_focal_title": "🎯 1. Grafo Focale delle Relazioni (Effetto Domino)",
    "page3_focal_info_aria": "Informazioni Grafo Focale",
    "page3_focal_info_tooltip": (
        "<strong>Esplorazione cumulativa What-If (Albero di Navigazione)</strong><br>"
        "Combina passo dopo passo pi&ugrave; behavior co-occorrenti (<em>B<sub>1</sub> &and; B<sub>2</sub> &and; &hellip; &and; B<sub>k</sub></em>) "
        "per osservare come si restringono le Process Execution condivise e come varia il <strong>TC medio</strong>.<br>"
        "&bull; <strong>Percorso sopra:</strong> gli step gi&agrave; scelti appaiono come pillole tratteggiate compatte (clicca uno step o il breadcrumb per tornare indietro).<br>"
        "&bull; <strong>Candidati sotto:</strong> i behavior pi&ugrave; co-occorrenti nel sottoinsieme attuale. "
        "Freccia <strong>blu</strong> = TC stabile o migliore; freccia <strong>rossa</strong> = TC peggiora.<br>"
        "&bull; <strong>Escludi inclusi (100%):</strong> nasconde i candidati gi&agrave; presenti al 100% nel percorso senza nuove attivit&agrave;.<br>"
        "&bull; <strong>Interazioni:</strong> clicca un candidato per avanzare, il nodo attivo per aprire il <em>Dettaglio Behavior</em>, "
        "oppure <em>Dettaglio Step</em> per lo storico cumulativo dei KPI."
    ),
    "page3_focal_select_tooltip": "Behavior al centro",
    "page3_focal_links_label": "Legami:",
    "page3_focal_mode_top": "🔥 Top",
    "page3_focal_mode_top_tooltip": "Mostra i legami più frequenti",
    "page3_focal_mode_flop": "❄️ Flop",
    "page3_focal_mode_flop_tooltip": "Mostra i legami minimi / 0%",
    "page3_focal_btn_inspect": "🔍 Grafo",
    "page3_focal_btn_inspect_tooltip": "Apri il Pop-up del Behavior centrale",

    # Legenda del Grafo Focale
    "page3_legend_zones_label": "Fasce:",
    "page3_legend_zone_low": "Veloci ✓",
    "page3_legend_zone_mid": "Medi ✓",
    "page3_legend_zone_high": "Lenti ✓",
    "page3_legend_arrows_label": "Frecce:",
    "page3_legend_arrow_worse": "➔ Peggiora TC",
    "page3_legend_arrow_better": "➔ Stabile/Migliore",
    "page3_legend_arrow_zero": "┄ 0% mai insieme",

    # Banner modalità confronto nel Grafo Focale
    "page3_compare_banner_prefix": "Modalità Confronto attiva:",
    "page3_compare_banner_text": "clicca su 2 nodi del grafo per confrontarli",
    "page3_compare_none_selected": "nessuno selezionato",
    "page3_compare_btn_launch": "⚖️ Apri Confronto",
    "page3_compare_btn_cancel": "Annulla",

    # Modalità Navigazione nel Grafo Focale
    "page3_nav_btn_label": "🧭 Modalità Navigazione",
    "page3_nav_btn_active_label": "🧭 Esci da Navigazione",
    "page3_nav_btn_tooltip": "Esplora percorsi cumulativi tra Behaviors filtrando progressivamente le Process Executions",
    "page3_nav_path_label": "Percorso:",
    "page3_nav_kpi_pe_label": "PE condivise:",
    "page3_nav_kpi_tc_label": "TC medio:",
    "page3_nav_btn_steps": "📋 Dettaglio Step",
    "page3_nav_btn_steps_tooltip": "Mostra lo storico dei KPI intermedi passo per passo",
    "page3_nav_btn_exit": "Esci",
    "page3_nav_tooltip_center_hint": "👉 <strong>Clicca</strong> per aprire il Pop-up con il Grafo UML",
    "page3_nav_tooltip_candidate_hint": "👉 <strong>Clicca</strong> per avanzare lungo questo Behavior",
    "page3_nav_tooltip_zero_desc": "Nessuna PE in comune con il percorso attuale (0% · 0 PE)",

    # Modale Dettaglio Step (Modalità Navigazione)
    "modal_nav_steps_title": "📋 Dettaglio Step — Storico KPI del Percorso",
    "modal_nav_steps_subtitle": "Evoluzione del numero di Process Executions e del Tempo di Completamento (TC) medio lungo i filtri cumulativi",
    "modal_nav_steps_close_tooltip": "Chiudi dettaglio step",
    "modal_nav_steps_col_step": "Step",
    "modal_nav_steps_col_filter": "Filtro Cumulativo",
    "modal_nav_steps_col_pe": "PE Rimaste",
    "modal_nav_steps_col_tc": "TC Medio",
    "modal_nav_steps_col_delta": "Variazione TC (vs step prec.)",
    "modal_nav_steps_root_label": "Log completo",
    "modal_nav_steps_root_desc": "Tutte le Process Executions della configurazione attiva",

    # Card destra Pagina 3: Mappa Strategica a 4 Quadranti
    "page3_bubble_title": "🫧 3. Mappa Strategica (4 Quadranti: TC vs Supporto S)",
    "page3_bubble_info_aria": "Informazioni Mappa Strategica",
    "page3_bubble_info_tooltip": (
        "Posiziona ogni Behavior per Tempo Medio <strong>TC</strong> (asse X) e Supporto <strong>S</strong> (asse Y) "
        "rispetto alle medie (linee tratteggiate). Tutte le bolle hanno dimensione e colore neutro uniformi perché "
        "i quadranti mostrano già tempi e frequenze. Usa <strong>Scala S: Log</strong> per separare i punti in basso, "
        "oppure clicca su un quadrante in alto per zoomarlo."
    ),
    "page3_bubble_yscale_label": "Scala S:",
    "page3_bubble_yscale_linear": "Lineare",
    "page3_bubble_yscale_log": "Log",
    "page3_bubble_legend_all": "Tutti",
    "page3_bubble_legend_q1": "🚨 Critici",
    "page3_bubble_legend_q2": "🚀 Pilastri Veloci",
    "page3_bubble_legend_q4": "⚠️ Anomalie",
    "page3_bubble_legend_q3": "💡 Rapidi Rari",
    "page3_nav_leaf_title": "🏁 Fine ramo raggiunta",
    "page3_nav_leaf_desc": "Nessun altro Behavior co-occorre con tutte le scelte fatte finora in questo percorso. Usa la barra sopra per tornare a un passo precedente o aprire il Riepilogo Passi.",

    # Etichette dei 4 quadranti e assi sul canvas Chart.js (usate in app.js)
    "page3_canvas_q_fast_pillars": "🚀 PILASTRI VELOCI (Frequenti & Rapidi)",
    "page3_canvas_q_critical_bottlenecks": "🚨 COLLI DI BOTTIGLIA CRITICI (Frequenti & Lenti)",
    "page3_canvas_q_fast_niche": "💡 RAPIDI RARI (Nicchia)",
    "page3_canvas_q_slow_anomalies": "⚠️ ANOMALIE LENTE (Rari & Lenti)",
    "page3_canvas_x_axis": "Tempo di Completamento Medio (TC) ➔ Più a destra = Più lento",
    "page3_canvas_y_axis": "Supporto (S) ➔ Più in alto = Più frequente",

    # =========================================================================
    # 4. POP-UP MODAL 1: GRAFO DEL SINGOLO BEHAVIOR (STILE CLASSI UML) & KPI
    # =========================================================================
    "modal_beh_default_title": "Struttura del Behavior",
    "modal_beh_info_aria": "Guida grafo UML",
    "modal_beh_info_tooltip": (
        "Schema UML del Behavior: ogni riquadro blu rappresenta un'attività con gli oggetti coinvolti e "
        "la relativa molteplicità (<strong>singolo (1)</strong> o <strong>molti (*)</strong>); le frecce "
        "colorate mostrano il flusso di ciascun oggetto tra attività successive. In basso trovi i KPI "
        "(<strong>S</strong>, <strong>TC</strong>, <strong>TC̄</strong>, impatto) e le eventuali "
        "relazioni di inclusione esatta (100%) con sovra-behavior e sotto-behavior."
    ),
    "modal_beh_btn_fit": "🔍 Adatta Grafo",
    "modal_beh_btn_fit_tooltip": "Centra e adatta il grafo",
    "modal_beh_btn_close_tooltip": "Chiudi (oppure premi Indietro nel browser)",

    # Tooltip dei 4 KPI nel pop-up del singolo Behavior
    "modal_beh_kpi_s_tooltip": "Supporto (S): numero e % di Process Execution in cui il Behavior si verifica.",
    "modal_beh_kpi_tc_tooltip_prefix": "Tempo di Completamento medio delle Process Execution con",
    "modal_beh_kpi_tc_comp_tooltip_prefix": "Tempo di Completamento medio complementare (Process Execution senza",
    "modal_beh_kpi_impact_tooltip": (
        "Impatto sul tempo: differenza tra <span class=\"kpi-overline\">TC</span> (senza) e TC (con). "
        "Positivo = velocizza, negativo = rallenta."
    ),

    # Testi cardinalità nei nodi UML e spiegazione passaggi (usati in app.js)
    "uml_card_many": "molti (*)",
    "uml_card_single": "singolo (1)",
    "uml_step_card_many": "più oggetti (*)",
    "uml_step_card_single": "singolo oggetto (1 ➔ 1)",
    "modal_beh_steps_header_prefix": "Passaggi del Behavior",
    "modal_beh_single_activity_prefix": "Attività singola:",

    # =========================================================================
    # 5. POP-UP MODAL 2: CONFRONTO DIRETTO TRA 2 BEHAVIORS
    # =========================================================================
    "modal_cmp_title": "⚖️ Confronto Diretto tra Behaviors",
    "modal_cmp_info_aria": "Informazioni Confronto",
    "modal_cmp_info_tooltip": (
        "Confronto strutturale e temporale tra 2 Behaviors: i nodi con header <strong>verde</strong> "
        "rappresentano attività in comune, quelli con header <strong>giallo/ambra</strong> attività esclusive "
        "di quel Behavior. I badge oggetto mantengono i colori standard del dataset."
    ),
    "modal_cmp_shared_activities_label": "Attività in Comune (header verde):",
    "modal_cmp_exclusive_activities_label": "Attività Esclusive (header ambra):",
    "modal_cmp_co_occurrence_label": "Esecuzioni (PE) con entrambi:",
    "modal_cmp_impact_label": "Impatto (<span class=\"kpi-overline\">TC</span> &minus; TC):",

    # =========================================================================
    # 6. POP-UP MODAL 3: ALBERO DELLE CONFIGURAZIONI DI ASTRAZIONE (GAMMA)
    # =========================================================================
    "modal_abs_title": "🎛️ Albero delle Configurazioni di Astrazione (&gamma;)",
    "modal_abs_info_aria": "Informazioni Albero Astrazioni",
    "modal_abs_info_tooltip": (
        "Seleziona il livello di astrazione per ciascun tipo di oggetto nella propria gerarchia colorata. "
        "I livelli non presenti nel file minato sono barrati, mentre le configurazioni che producono "
        "<strong>0 Behaviors</strong> sono mostrate in grigio solido con badge <strong>0 Beh</strong> e non sono selezionabili."
    ),
    "modal_abs_legend_label": "Stato livelli:",
    "modal_abs_legend_active": "Selezionato (attivo)",
    "modal_abs_legend_valid": "Disponibile (&ge; 1 Beh)",
    "modal_abs_legend_cascade": "Disponibile (adatta altri oggetti ⇄)",
    "modal_abs_legend_zero_beh": "0 Behaviors estratti (non cliccabile)",
    "modal_abs_legend_unmined": "Non presente nel file minato",
    "modal_abs_zero_beh_badge": "0 Beh",
    "modal_abs_tooltip_unmined": "Livello non presente in alcuna configurazione minata",
    "modal_abs_tooltip_zero_beh": (
        "Configurazione analizzata ma con 0 Behaviors estratti (nessun pattern supera il supporto minimo) — Non selezionabile"
    ),
    "modal_abs_tooltip_incompatible": "Incompatibile con il livello selezionato",
    "modal_abs_tooltip_cascade": "Clicca per selezionare (adatterà automaticamente gli altri oggetti a una configurazione con Behaviors > 0)",
    "modal_abs_tooltip_direct": "Clicca per selezionare questo livello",
    "modal_abs_metric_behaviors": "Behaviors Estratti",
    "modal_abs_metric_k": "Classi di Equivalenza (K)",
    "modal_abs_metric_compression": "Compressione",
    "modal_abs_metric_reduction": "Riduzione",
    "modal_abs_btn_keep": "✓ Mantieni Configurazione",
    "modal_abs_btn_apply": "✓ Attiva Questa Configurazione",
    "modal_abs_badge_current": "✓ Attualmente Attiva",

    # =========================================================================
    # 7. POP-UP MODAL 4: CARICAMENTO SORGENTE DATI (PKL + CSV + SQLITE)
    # =========================================================================
    "modal_loader_title": "📂 Configura Sorgente Dati (PKL + CSV + SQLite OCEL)",
    "modal_loader_sec1_title": "1. Carica da Percorso Cartella",
    "modal_loader_btn_load": "Carica",
    "modal_loader_sec2_title": "2. Carica File dal Computer",
    "modal_loader_btn_upload": "Upload",

    # =========================================================================
    # 8. NUOVE STRINGHE UI (SETTING, DASHBOARD, ALBERO CONFIG, CONFRONTO, NARRATIVA)
    # =========================================================================
    "nav_tab_behaviors": "Behaviors",
    "nav_tab_dashboard": "Dashboard",
    "dash_sub_regtree": "1. Regression Tree (TC)",
    "dash_sub_split_profile": "2. Profilo Split (Perché)",
    "dash_sub_cross_tree": "3. Albero Cross-Config (γ')",
    "dash_sub_hierarchy": "4. Gerarchia di inclusione",
    "dash_sub_visual": "1. Esplorazione & Relazioni",
    "dash_sub_strategic": "2. Mappa Strategica",
    "dash_sub_cross_config": "4. Analisi tra le configurazioni",
    "dash_regtree_tooltip": (
        "<strong>Regression Tree sul Tempo di Completamento (CART)</strong><br>"
        "Analizza tutte le Process Execution della configurazione attiva utilizzando <strong>tutti i behavior</strong> come feature binarie (S&Igrave; presente / NO assente).<br>"
        "&bull; <strong>Criterio di split:</strong> ogni nodo sceglie il behavior che massimizza la <em>riduzione della varianza (MSE)</em> sul TC.<br>"
        "&bull; <strong>Radice:</strong> lascia <em>Automatica</em> per lo split globale ottimale oppure <em>Forza un behavior</em> (es. B3) per vedere come influenza il resto del processo.<br>"
        "&bull; <strong>Collegamenti:</strong> clicca qualsiasi nodo o foglia per ispezionare <em>Customer / Prodotti</em> nella Vista 2 oppure proiettare quelle esatte PE in un'altra configurazione &gamma;' nella Vista 3."
    ),
    "dash_split_profile_tooltip": (
        "<strong>Profilo Attributi dello Split (Perch&eacute; succede?)</strong><br>"
        "Analizza le Process Execution del nodo/foglia selezionato dal Regression Tree rispetto al log completo, indipendentemente dal livello di astrazione attivo.<br>"
        "&bull; <strong>Lift &gt; 1.0&times;:</strong> indica un valore di attributo (es. un cliente o un prodotto) sovra-rappresentato nello split rispetto alla media del log.<br>"
        "&bull; <strong>Ponte Cross-Config:</strong> su ogni card puoi proiettare le stesse PE in una configurazione &gamma;' che espone quel livello di astrazione."
    ),
    "dash_cross_tree_tooltip": (
        "<strong>Albero Cross-Configurazione (Drill-down su &gamma;')</strong><br>"
        "Prende l'esatto sottoinsieme di Process Execution isolato da uno split del Regression Tree nella configurazione attiva e costruisce un <strong>secondo Regression Tree</strong> "
        "utilizzando i behavior di un'altra configurazione di astrazione &gamma;' (es. pi&ugrave; fine per <em>customers</em>, <em>products</em> o <em>price_band</em>)."
    ),
    "topbar_setting_label": "Setting",
    "modal_abs_status_active": "Attiva",
    "modal_abs_status_preview": "In anteprima",
    "modal_abs_btn_apply_short": "Applica Configurazione",
    "modal_abs_kpi_beh_short": "Behaviors",
    "modal_abs_kpi_k_short": "Classi Eq. (K)",
    "modal_abs_kpi_comp_short": "Compressione",
    "modal_abs_kpi_red_short": "Riduzione",
    "modal_cmp_overlap_prefix": "Sovrapposizione tra behavior",
    "modal_cmp_structural_none": "Nessuna relazione strutturale",
    "modal_beh_inclusions_empty": "Nessuna relazione di inclusione",
    "dash_hierarchy_empty": "Nessuna relazione di inclusione trovata nella configurazione attiva.",
    "dash_hierarchy_tooltip": (
        "<strong>Gerarchia di inclusione (Vista Clessidra)</strong><br>"
        "Mostra le implicazioni esatte al 100% (<em>A &rArr; B</em>: ogni PE con A contiene anche B) "
        "con riduzione transitiva, focalizzate su un behavior alla volta.<br>"
        "&bull; <strong>Sopra:</strong> sovra-behavior pi&ugrave; generali (in cui il nodo &egrave; contenuto).<br>"
        "&bull; <strong>Al centro:</strong> behavior selezionato (sceglilo dalla sidebar <em>Radici / Famiglie</em> o <em>Tutti</em>).<br>"
        "&bull; <strong>Sotto:</strong> sotto-behavior pi&ugrave; specifici (contenuti nel nodo).<br>"
        "&bull; <strong>Frecce:</strong> blu continua = inclusione <em>strutturale</em> (sottografo); arancione tratteggiata = <em>solo empirica</em>. "
        "La % indica la quota di PE del nodo superiore coperta dal nodo inferiore.<br>"
        "&bull; <strong>Interazioni:</strong> clicca un nodo per centrarlo, il nodo centrale (o <em>Dettaglio</em>) per ispezionarlo, "
        "una freccia per il <em>Confronto 2&times;2</em>; usa <em>Diretti / Catena completa</em> per cambiare profondit&agrave;."
    ),
    "dash_hierarchy_tab_roots": "Radici / Famiglie",
    "dash_hierarchy_tab_all": "Tutti i Behavior",
    "dash_hierarchy_depth_1": "Diretti (1 livello)",
    "dash_hierarchy_depth_all": "Catena completa",
    "dash_cross_empty": "Nessun behavior correlato trovato nelle altre configurazioni.",
}

# Extensible verb lexicon for natural-language behavior narrative (Part 1, 5.2)
NARRATIVE_VERB_LEXICON = {
    "pick": {"infinitive": "prelevare", "participle": "prelevato"},
    "create": {"infinitive": "creare", "participle": "creato"},
    "send": {"infinitive": "spedire", "participle": "spedito"},
    "deliver": {"infinitive": "consegnare", "participle": "consegnato"},
    "delivered": {"infinitive": "consegnare", "participle": "consegnato"},
    "confirm": {"infinitive": "confermare", "participle": "confermato"},
    "confirmed": {"infinitive": "confermare", "participle": "confermato"},
    "place": {"infinitive": "inserire", "participle": "inserito"},
    "pay": {"infinitive": "pagare", "participle": "pagato"},
    "paid": {"infinitive": "pagare", "participle": "pagato"},
    "payment reminder": {"infinitive": "sollecitare", "participle": "sollecitato", "business": "su {obj} viene inviato un sollecito di pagamento"},
    "failed delivery": {"infinitive": "fallire", "participle": "fallito", "business": "la consegna di {obj} fallisce"},
    "cancel": {"infinitive": "annullare", "participle": "annullato"},
    "cancelled": {"infinitive": "annullare", "participle": "annullato"},
    "ship": {"infinitive": "spedire", "participle": "spedito"},
    "shipped": {"infinitive": "spedire", "participle": "spedito"},
    "pack": {"infinitive": "imballare", "participle": "imballato"},
    "packed": {"infinitive": "imballare", "participle": "imballato"},
    "check": {"infinitive": "verificare", "participle": "verificato"},
    "verify": {"infinitive": "verificare", "participle": "verificato"},
    "approve": {"infinitive": "approvare", "participle": "approvato"},
    "reject": {"infinitive": "rifiutare", "participle": "rifiutato"},
    "close": {"infinitive": "chiudere", "participle": "chiuso"},
    "open": {"infinitive": "aprire", "participle": "aperto"},
    "start": {"infinitive": "avviare", "participle": "avviato"},
    "complete": {"infinitive": "completare", "participle": "completato"},
    "receive": {"infinitive": "ricevere", "participle": "ricevuto"},
    "return": {"infinitive": "restituire", "participle": "restituito"},
    "refund": {"infinitive": "rimborsare", "participle": "rimborsato"},
    "invoice": {"infinitive": "fatturare", "participle": "fatturato"},
    "update": {"infinitive": "aggiornare", "participle": "aggiornato"},
    "produce": {"infinitive": "produrre", "participle": "prodotto"},
    "assemble": {"infinitive": "assemblare", "participle": "assemblato"},
    "store": {"infinitive": "immagazzinare", "participle": "immagazzinato"},
    "move": {"infinitive": "spostare", "participle": "spostato"},
    "register": {"infinitive": "registrare", "participle": "registrato"},
}
