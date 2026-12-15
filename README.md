# OCPM Behavior Analytics - Big Data Tool

Web application per analizzare visualmente i **Behaviors Object-Centric** estratti da log OCEL (Object-Centric Event Logs) e valutare il loro impatto sulle **Process Execution (PE)**.

Il tool presenta un’interfaccia interattiva pensata sia per l’analista di processo sia per il management. Ogni Behavior può essere ispezionato attraverso KPI quantitativi, rappresentazioni grafiche delle attività e relazioni con gli altri comportamenti.

## Funzionalità attuali

### KPI e classificazione dei Behaviors

- **Supporto ($S$):** numero di Process Execution in cui compare il Behavior.
- **Tempo di completamento ($TC$):** tempo medio delle PE che contengono il Behavior.
- **Tempo di completamento complementare ($TC_{comp}$):** tempo medio delle PE che non contengono il Behavior.
- **Impatto sul tempo:** differenza $\overline{TC}_{comp} - TC$, con indicazione grafica dei Behaviors che accelerano o rallentano il processo.
- Visualizzazione dei valori in unità leggibili oppure in secondi tramite il controllo globale dell’unità di tempo.
- Classificazione dei Behaviors in tre fasce basate sulla deviazione standard: **veloci**, **medi** e **lenti**.
- Soglia $\kappa\sigma$ regolabile tramite slider per modificare la dimensione della fascia centrale.

### Esplorazione dei Behaviors

L’interfaccia include una tabella principale dei Behaviors con:

- ricerca testuale;
- ordinamento dei dati per ID, supporto, $TC$, $TC_{comp}$ e impatto;
- raggruppamento per fascia;
- barre visive di supporto;
- identificazione dei Behaviors che velocizzano o rallentano il processo;
- apertura del dettaglio tramite click sulla riga o sull’identificativo.

Accanto alla tabella è disponibile un pannello distribuibile a scomparsa con istogramma e distribuzione dei Behaviors per $TC$ medio. Le fasce possono essere selezionate singolarmente o insieme per filtrare i risultati.

### Dettaglio del singolo Behavior

Il pop-up di ispezione mostra:

- i quattro KPI principali;
- il grafo diretto delle attività e degli oggetti;
- le molteplicità dei tipi di oggetto;
- i collegamenti tra attività con colore e spessore differenziati per tipo e volume degli oggetti;
- la spiegazione in linguaggio semplice delle attività del Behavior;
- il contributo percentuale alle fasce basse, medie e alte;
- la configurazione gamma ($\gamma$) attiva;
- le relazioni di inclusione o sovrapposizione con altri Behaviors.
- controlli dedicati per zoom e ricentramento del grafo.

### Confronto tra Behaviors

Il tool consente di selezionare fino a due Behaviors dalla tabella o dalla mappa strategica e confrontarli in un unico pop-up:

- grafi affiancati delle attività;
- evidenziazione delle attività comuni ed esclusive;
- indice di Jaccard;
- analisi della sovrapposizione nelle PE;
- identificazione delle relazioni di sottoinsieme e sovrainsieme tra Behaviors.

### Esplorazione delle relazioni

La vista **Esplorazione & Relazioni** offre:

- selezione del Behavior focale;
- rete Ego-Network dei Behaviors più correlati;
- regolazione dinamica del numero di collegamenti mostrati;
- navigazione cumulativa lungo i Behaviors;
- esclusione opzionale dei comportamenti ridondanti;
- visualizzazione dei segni delle relazioni tra Behaviors;
- breadcrumb dei passaggi effettuati;
- riepilogo delle PE residue, del $TC$ medio e della variazione rispetto alla media globale;
- tabella dettagliata dei passaggi della navigazione;
- anteprima del grafo al passaggio del mouse sui nodi.

### Mappa strategica

La vista **Mappa Strategica** rappresenta i Behaviors in una matrice a bolle con:

- $TC$ medio sull’asse orizzontale;
- supporto $S$ sull’asse verticale;
- classificazione in quattro quadranti:
  - colli di bottiglia critici;
  - pilastri veloci;
  - anomalie lente;
  - varianti rapide di nicchia.
- filtri per quadrante;
- KPI dinamici relativi alla selezione;
- apertura del dettaglio di un Behavior dalla singola bolla;
- confronto diretto tra due Behaviors dalla mappa.

### Livelli di astrazione $\gamma$

Il pulsante di configurazione nella barra superiore apre l’albero delle astrazioni:

- visualizzazione dei livelli disponibili per ogni tipo di oggetto OCEL;
- confronto delle configurazioni $\gamma$ precedentemente estratte;
- numero di Behaviors e configurazione attiva per ogni livello;
- applicazione di una nuova configurazione con aggiornamento immediato di tutti i pannelli;
- gestione di livelli compatibili, non minati e con zero Behaviors;
- sincronizzazione della configurazione nella cronologia del browser.

### Gestione del dataset

Il tool permette di:

- ricaricare un dataset da una cartella locale;
- caricare un bundle contenente i file del progetto tramite interfaccia web;
- mostrare il dataset attivo e il tipo di oggetto guida;
- riportare il numero di Process Executions, eventi e oggetti disponibili.

### Navigazione e interfaccia

- tre viste principali selezionabili dalla barra superiore;
- cronologia del browser sincronizzata con scheda, configurazione, filtri e pop-up aperto;
- supporto ai pulsanti Indietro e Avanti;
- pannelli informativi tramite tooltip;
- colori consistenti per tipi di oggetto e fasce temporali;
- chiusura dei pop-up con pulsante dedicato, click esterno o tasto Esc.

---

## 🚀 Avvio Rapido

### Con Docker (Consigliato)
```powershell
docker compose up --build
```
Poi apri il browser su: **http://localhost:8050**

### In Locale con Python
```powershell
py -m pip install -r requirements.txt
py app.py
```
Poi apri il browser su: **http://localhost:8050**

---

## Possibili Aggiunte