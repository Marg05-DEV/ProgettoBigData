# Big Data OCPM Behavior Analysis Tool

Web application interattiva per l'esplorazione macro-statistica delle **Process Execution (PE)**, il filtraggio statistico tripartito su distribuzione Gaussiana e l'analisi multi-fascia dei **Behaviors Object-Centric** (Reti di Petri Object-Centric e confronto strutturale side-by-side).

---

## Architettura e Funzionalità Implementate

Il tool implementa le 3 fasi del documento di specifica e mock-up (`relazione01.pdf`):

1. **Fase 1 — Situation Table e Filtraggio Statistico su Distribuzione (`1.1` & `2.2`)**:
   - **Situation Table Interattiva ($PE \times B^\gamma + KPI$)**: riporta ogni Process Execution ($PE_1 \dots PE_x$) con le colonne di presenza/assenza (`Y`/`N`) per ciascun Behavior $B_1 \dots B_N$ e le colonne KPI (**TC**: Completion Time, **C**: Costo, **S**: numero di behaviors attivi nella PE). Supporta ricerca, ordinamento e paginazione.
   - **Grafico di Distribuzione del KPI (Curva Gaussiana)**: istogramma empirico + curva di densità Gaussiana calcolati sul KPI selezionato, sincronizzati dinamicamente al variare del livello di astrazione $\gamma$.
   - **Thresholding Tripartito**: taglio per soglia percentuale sulle code (es. `5%` $\rightarrow$ `2.5%` coda sinistra + `2.5%` coda destra) oppure per deviazione standard ($\mu \pm k\sigma$), che partiziona le PE in tre fasce disgiunte:
     - 🟢 **Zona 1 (`TC sotto media` / Fast / Left Tail)**
     - 🟡 **Zona 2 (`TC in media` / In-Control / Mainstream)**
     - 🔴 **Zona 3 (`TC sopra media` / Slow / Right Tail)**

2. **Fase 2 — Profilazione Tripartita dei Behaviors (`1.2`, `2.1` & `2.2`)**:
   - **Selezione Flessibile a 1, 2 o 3 Fasce**: cliccando sui pulsanti delle fasce (o direttamente sulle barre dell'istogramma), la tabella dei Behaviors mostra i valori calcolati per la singola fascia o affianca i valori colorati (verde / giallo / rosso) per 2 o 3 fasce contemporaneamente (come da Mock-up p. 7).
   - **KPI per ogni Behavior**:
     - **Supporto ($S$)**: numero di PE in cui il behavior è attivo (`Y`), incluso il caso $S = 0$ in una specifica fascia.
     - **Completion Time medio ($TC$)**: media del tempo di completamento delle PE in cui compare il behavior.
     - **Complemento del Completion Time medio ($TC_{comp}$)**: media del tempo di completamento delle PE in cui **non** compare il behavior.
     - **Miglioramento ($TC_{comp} - TC$)**: quanto il behavior velocizza ($>0$) o rallenta ($<0$) mediamente il tempo di completamento.
   - **Cruscotto Sintetico a 6 Box**: riporta per le fasce selezionate il numero di *Behaviors con $S > 0$* (es. `34 su N`), *Supporto medio*, *TC medio*, *$TC_{comp}$ medio*, *$TC_{comp} - TC$ medio*, *Densità comportamentale media* (behaviors attivi per PE) e *Costo medio*.

3. **Fase 3 — Ispezione Grafica (Rete di Petri) e Confronto Diretto (`1.3` & `2.1`)**:
   - **Ispezione Singolo Behavior (Mock-up p. 4)**: cliccando su un behavior vengono visualizzati i 4 box KPI (`Support`, `Mean TC`, `TC w/out B`, `TC_comp - TC`), il grafico scatter PE vs TC, il grafico a torta (ripartizione % delle PE del behavior nelle 3 fasce), la **Rete di Petri Object-Centric (OCPN)** (o il Grafo Diretto DAG) interattiva in Cytoscape.js e la **Scheda Descrittiva Parametrica a 4 blocchi**.
   - **Confronto Side-by-Side tra Behaviors (Mock-up p. 5)**: selezionando 2 o più behaviors tramite checkbox e cliccando su **Confronta**, i rispettivi grafi vengono renderizzati fianco a fianco evidenziando le attività condivise (in verde), le attività esclusive (in giallo) e l'indice di Jaccard di co-occorrenza sulle Process Execution.

---

## File in Ingresso Supportati

Il tool legge direttamente una cartella di output (di default `./esempi csv`) contenente:
- `mined_behaviors.pkl` (bundle contenente le Process Execution, i KPI, i livelli di astrazione $\gamma$ e i Behaviors estratti)
- `*.csv` (es. `order-management_filtered.csv`, `order-management_filtered_cfg_timing.csv`, `order-management_filtered_configs.csv`)
- `*.sqlite` (es. `order-management_filtered.sqlite` contenente il log OCEL)

È possibile cambiare cartella o caricare nuovi file direttamente dall'interfaccia tramite il pulsante **📂 Sorgente Dati**.

---

## Avvio Rapido

### Opzione A: Con Docker (Consigliato)

```bash
docker compose up --build
```

Poi apri il browser su: **http://127.0.0.1:8050**

### Opzione B: In Locale con Python

```bash
pip install -r requirements.txt
py app.py
```

Poi apri il browser su: **http://127.0.0.1:8050**

---
## Possibili Aggiunte
- Utilizzare per i KPI (es. TC_comp) la stessa "nomenclatura" usata nel tool loro e, credo, riportati anche sul paper (es. $$\overline{TC}$$). Per spiegare si può aggiungere la descrizione del KPI passando sopra alla cella con il titolo del KPI (hover) facendola uscire come una nuvoletta.
- Rendere la barra laterale per filtrare chiudibile e apribile (come succede per quella laterale a sinistra) così da dare un focus maggiore sulla parte centrale (tabelle, grafi)
- Aggiungere la percentuale di supporto come KPI dei behaviors. Infatti è utile vedere quei behaviors che in percentuale occorrono, per esempio, nelle PE più veloci. Facendo un esempio: un behavior potrebbe avere un supporto in valore assoluto di 100 per la fascia sotto media ma anche un supporto di 1900 per la fascia media perché è un behavior che compare in tutte le PE. Allora è più interessante sapere di un behavior che su un supporto totale di 50, 30 è nella fascia sotto media