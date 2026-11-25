# OCPM Behavior Analytics — Big Data Tool
# OCPM Behavior Analytics — Big Data Tool

Web application interattiva per l'analisi visuale dei **Behaviors Object-Centric** estratti da log di processo **OCEL (Object-Centric Event Logs)** su più livelli di astrazione ($\gamma$).

Il tool è progettato per guidare sia l'**analista di processo** che il **management / CEO** nell'esplorazione delle **Process Execution (PE)** e dei **Behaviors ($B_1 \dots B_N$)**, concentrandosi su due KPI fondamentali e immediati:
- **Supporto ($S$)**: frequenza del Behavior (in quante Process Execution il sotto-grafo comportamentale si verifica).
- **Tempo di Completamento ($TC$)**: durata media delle Process Execution caratterizzate dal Behavior ($TC$), confrontata con la durata media delle esecuzioni in cui il Behavior non compare ($TC_{comp}$), da cui deriva l'**Impatto sul tempo ($TC_{comp} - TC$)**.
Web application interattiva per l'analisi visuale dei **Behaviors Object-Centric** estratti da log di processo **OCEL (Object-Centric Event Logs)** su più livelli di astrazione ($\gamma$).

Il tool è progettato per guidare sia l'**analista di processo** che il **management / CEO** nell'esplorazione delle **Process Execution (PE)** e dei **Behaviors ($B_1 \dots B_N$)**, concentrandosi su due KPI fondamentali e immediati:
- **Supporto ($S$)**: frequenza del Behavior (in quante Process Execution il sotto-grafo comportamentale si verifica).
- **Tempo di Completamento ($TC$)**: durata media delle Process Execution caratterizzate dal Behavior ($TC$), confrontata con la durata media delle esecuzioni in cui il Behavior non compare ($TC_{comp}$), da cui deriva l'**Impatto sul tempo ($TC_{comp} - TC$)**.

---

## 🧭 Struttura del Tool e Guida alla Lettura dei Grafici

L'applicazione è organizzata in **4 schermate principali** selezionabili dalla barra superiore (con **cronologia del browser `window.history` sempre attiva**, per cui i tasti *Indietro* `←` e *Avanti* `→` del browser riportano sempre alla vista o al pop-up precedente), più un **Pop-up Modale di Ispezione del Behavior** accessibile con un click da qualsiasi tabella o grafico.

---

### 📊 1. Schermata 1 — Situation Table & Grafico di Distribuzione dei Behaviors

La prima schermata presenta una vista pulita divisa in due soli componenti affiancati:

#### A. Situation Table ($PE \times B^\gamma$) — *A sinistra*
- **Che cos'è**: È la matrice booleana di occorrenza che mette in relazione ogni **Process Execution ($PE_1 \dots PE_M$)** sulle righe con i **Behaviors estratti ($B_1 \dots B_N$)** sulle colonne, affiancati dal **Tempo di Completamento ($TC$)** e dal numero totale di behaviors attivi nella PE (**$S$**).
- **Come si legge**:
  - Una cella con **`Y`** (evidenziata in azzurro) indica che quel Behavior si è verificato all'interno di quella Process Execution.
  - Una cella con **`N`** indica che quel Behavior è assente in quella Process Execution.
- **Interazione e informazioni**:
  - **Cliccando sull'intestazione di una colonna (`B1 🔍`, `B2 🔍`...) o su una qualsiasi cella `Y`**, si apre istantaneamente il **Pop-up del Behavior** con il suo grafo strutturale e i suoi KPI.
  - È possibile ordinare le Process Execution per `TC` (dalla più rapida alla più lenta o viceversa) o per numero di behaviors attivi `S`, così da individuare subito gli ordini anomali o più complessi.

#### B. Grafico di Distribuzione dei Behaviors per TC Medio — *A destra*
- **Che cos'è**: È un istogramma combinato con una **curva di densità Gaussiana** calcolato **direttamente sui Behaviors** (e non sulle singole PE).
- **Come si legge**:
  - **Asse Orizzontale (X)**: rappresenta il **Tempo di Completamento Medio ($TC$)** associato ai Behaviors. Più ci si sposta a destra, più i Behaviors sono associati a esecuzioni lente.
  - **Asse Verticale (Y)**: rappresenta **quanti Behaviors** cadono in ciascun intervallo di tempo.
  - **Le 3 Linee Verticali Tratteggiate** e i **3 Colori** dividono i Behaviors in tre coorti in base alla soglia impostata sulle code (es. `20%` $\rightarrow$ `10%` coda sinistra + `10%` coda destra):
    1. 🟢 **Zona 1 — Behaviors Veloci (TC Sotto Media)**: comportamenti associati ai tempi di completamento più rapidi.
    2. 🟡 **Zona 2 — Behaviors Standard (TC In Media)**: comportamenti che rappresentano il flusso operativo ordinario dell'azienda.
    3. 🔴 **Zona 3 — Behaviors Lenti / Colli di Bottiglia (TC Sopra Media)**: comportamenti critici associati a forti rallentamenti (es. solleciti di pagamento, riordini merce, consegne fallite).
- **Che informazioni dà**: Permette di capire se i rallentamenti del processo sono concentrati in pochi Behaviors estremi (coda destra rossa) e di **filtrare con un click** una o più fasce per passare alla **Lista dei Behaviors**.

---

### 📋 2. Schermata 2 — Lista dei Behaviors e Confronto Strutturale

Accessibile cliccando su una barra del grafico di distribuzione, sul pulsante *"Vedi Lista Behaviors Filtrati"* o sulla seconda scheda in alto:

- **Tabella Visuale dei Behaviors**: elenca i Behaviors appartenenti alle fasce selezionate (`Veloci`, `Medi`, `Lenti`) mostrando per ciascuno:
  - **Sequenza sintetica delle attività** e **Oggetti OCEL coinvolti** (`orders`, `items`, `packages`);
  - **Barra di Supporto ($S$)**: volume e percentuale di Process Execution in cui il Behavior è presente;
  - **$TC$ Medio (con Behavior)** vs **$TC_{comp}$ (senza Behavior)**;
  - **Impatto su TC ($TC_{comp} - TC$)**:
    - Se $TC_{comp} - TC > 0$ ($\Rightarrow TC < TC_{comp}$): indicato in verde (**`⚡ Velocizza`**), significa che quando questo Behavior è presente il processo termina mediamente prima.
    - Se $TC_{comp} - TC < 0$ ($\Rightarrow TC > TC_{comp}$): indicato in rosso (**`🐢 Rallenta`**), significa che la presenza di questo Behavior allunga il tempo di completamento (è un sintomo o causa di collo di bottiglia).
- **Confronto Diretto Side-by-Side**: spuntando 2 o più Behaviors con le checkbox e cliccando su **`⚖️ Confronta Selezionati`**, i rispettivi grafi vengono mostrati affiancati a tutta larghezza, colorando in **verde le attività in comune**, in **giallo le attività esclusive** e riportando l'**Indice di Jaccard** (quante volte i Behaviors avvengono insieme nelle stesse PE).

---

### 🔍 Pop-up Modale — Grafo Diretto Esplicito del Behavior

Cliccando su qualsiasi Behavior (dalla Situation Table, dalla Lista Behaviors o dalle Mappe Visive) si apre il **Pop-up del Behavior**, progettato per essere immediatamente comprensibile anche a chi non conosce il formalismo delle Reti di Petri:

- **Grafo Diretto delle Attività e degli Oggetti (DAG Esplicito)**:
  - **Riquadri (Nodi)**: rappresentano le **Attività** del processo (es. `PICK ITEM`, `CREATE PACKAGE`, `SEND PACKAGE`). Sotto il nome dell'attività sono esplicitati in chiaro gli oggetti coinvolti e la loro molteplicità: **`singolo (1)`** se l'attività opera su un solo oggetto di quel tipo, **`molti (*)`** se opera su un insieme di oggetti (es. più articoli `items` impacchettati in un singolo pacco `packages`).
  - **Frecce Colorate (Archi)**: rappresentano il **flusso/passaggio degli oggetti** da un'attività alla successiva (es. `items [1 ➔ *]`, `packages [1 ➔ 1]`). Lo spessore maggiorato evidenzia i flussi multi-oggetto (`*`), mentre il colore distingue il tipo di oggetto (`orders`, `items`, `packages`).
  - **Controlli Zoom Dedicati (`➕`, `➖`, `🎯 Ricentra`)**: lo zoom con la rotella del mouse è disattivato per evitare zoom accidentali durante lo scorrimento della pagina; i pulsanti in alto a destra nel grafo permettono di ingrandire o ricentrare il grafo con un click.
- **Anello delle Fasce (Donut Chart)**: in basso a destra nel pop-up, un cerchio vuoto all'interno con bordo colorato (`verde / giallo / rosso`) mostra la ripartizione percentuale delle PE di quel Behavior tra tempi bassi, medi e alti.

---

### 🕸️ 3. Schermata 3 — Mappa Visiva & Relazioni tra Behaviors (Executive Visual Analytics)

Questa schermata sostituisce le tabelle numeriche con **due visualizzazioni ad alto impatto grafico** pensate per un'analisi immediata da parte del management / CEO:

#### Grafico 1 (A sinistra): 🎯 Grafo Focale delle Relazioni tra Behaviors (Effetto Domino sul TC)
- **Che cos'è**: È un **grafo focale (Ego-Network a 2 colonne)** che pone a sinistra il **Behavior Centrale selezionato** e a destra i **Top Behaviors che si verificano più frequentemente insieme a lui** nelle stesse Process Execution.
- **Come si legge (Blocchi e Frecce)**:
  1. **Colore dei Blocchi = Fascia di Tempo di Completamento ($TC$) del Behavior**:
     - 🟢 **Verde**: Behavior Veloce (*Sotto media*)
     - 🟡 **Giallo**: Behavior Standard (*In media*)
     - 🔴 **Rosso**: Behavior Lento / Collo di Bottiglia (*Sopra media*)
  2. **Colore delle Frecce = Effetto Combinato ("Effetto Domino") sul TC**:
     - 🔴 **Freccia Rossa**: quando il Behavior centrale e il Behavior collegato avvengono **insieme** nella stessa Process Execution, il Tempo di Completamento medio **peggiora ulteriormente** (la loro combinazione rallenta ancora di più il processo).
     - 🔵 **Freccia Blu**: quando i due Behaviors avvengono insieme, il Tempo di Completamento **rimane stabile o migliora** rispetto al Behavior centrale.
  3. **Spessore della Freccia e Percentuale (`% insieme`)**: indica in quale percentuale delle esecuzioni del Behavior centrale compare anche il Behavior collegato.
- **Interazione**:
  - **Cliccando su uno dei blocchi collegati a destra**, quel Behavior passa al centro del Grafo Focale per esplorarne i legami.
  - **Cliccando sul blocco centrale a sinistra** (o sul bottone *"🔍 Grafo Attività"*), si apre il Pop-up con il Grafo delle Attività del Behavior.

#### Grafico 2 (A destra): 🫧 Mappa Strategica a Bolle (Matrice a 4 Quadranti: TC vs Supporto)
- **Che cos'è**: È un **Bubble Chart strategico** diviso in **4 quadranti colorati** da due linee tratteggiate (la linea verticale è il **TC Medio**, la linea orizzontale è il **Supporto Medio**).
- **Come si legge**:
  - **Asse Orizzontale (X)**: Tempo di Completamento Medio ($TC$). Più una bolla è a **destra**, più il Behavior è **lento**.
  - **Asse Verticale (Y) e Raggio della Bolla**: Supporto ($S$). Più una bolla è **in alto e grande**, più il Behavior è **frequente**.
- **I 4 Quadranti Decisionali per il CEO**:
  1. 🚨 **Quadrante In Alto a Destra (Sfondo Rosso) — *Colli di Bottiglia Critici (Frequenti & Lenti)***:
     - Contiene i Behaviors con **alto supporto e alto tempo di completamento**. Sono la **priorità assoluta di intervento** per il CEO, perché rallentano un volume elevato di ordini.
  2. 🚀 **Quadrante In Alto a Sinistra (Sfondo Verde) — *Pilastri Veloci (Frequenti & Rapidi)***:
     - Contiene i Behaviors frequenti che mantengono tempi bassi. Rappresentano la spina dorsale efficiente del processo aziendale.
  3. ⚠️ **Quadrante In Basso a Destra (Sfondo Giallo/Ambra) — *Anomalie Lente (Rari & Lenti)***:
     - Contiene i Behaviors con tempi molto alti ma basso supporto. Rappresentano **eccezioni procedurali o casi patologici rari** (es. doppi solleciti o consegne fallite ripetute): gravi quando accadono, ma meno impattanti sul volume globale rispetto al quadrante in alto a destra.
  4. 💡 **Quadrante In Basso a Sinistra (Sfondo Azzurro) — *Rapidi Rari (Nicchia)***:
     - Varianti rapide poco frequenti (*fast-track* specifici).
- **Interazione**: I pulsanti filtro sopra i grafici (`🟢 Veloci`, `🟡 Medi`, `🔴 Colli di Bottiglia`) permettono di isolare con un click solo una categoria di Behaviors su entrambe le mappe; cliccando su qualsiasi bolla si apre il Pop-up del Behavior.

---

### 🎛️ 4. Schermata 4 — Esplorazione dei Livelli di Astrazione ($\gamma$)

- Mostra per ciascun tipo di oggetto del log OCEL (es. `items`, `orders`, `packages`) la gerarchia degli attributi disponibili (es. `id` $\rightarrow$ `price` $\rightarrow$ `price_band` $\rightarrow$ `type`).
- Riporta la tabella comparativa di tutte le configurazioni $\gamma$ esplorate dal miner, indicando il numero di Behaviors estratti, le classi di equivalenza ($K$) e la percentuale di compressione, permettendo di cambiare configurazione attiva con un click.
## 🧭 Struttura del Tool e Guida alla Lettura dei Grafici

L'applicazione è organizzata in **4 schermate principali** selezionabili dalla barra superiore (con **cronologia del browser `window.history` sempre attiva**, per cui i tasti *Indietro* `←` e *Avanti* `→` del browser riportano sempre alla vista o al pop-up precedente), più un **Pop-up Modale di Ispezione del Behavior** accessibile con un click da qualsiasi tabella o grafico.

---

### 📊 1. Schermata 1 — Situation Table & Grafico di Distribuzione dei Behaviors

La prima schermata presenta una vista pulita divisa in due soli componenti affiancati:

#### A. Situation Table ($PE \times B^\gamma$) — *A sinistra*
- **Che cos'è**: È la matrice booleana di occorrenza che mette in relazione ogni **Process Execution ($PE_1 \dots PE_M$)** sulle righe con i **Behaviors estratti ($B_1 \dots B_N$)** sulle colonne, affiancati dal **Tempo di Completamento ($TC$)** e dal numero totale di behaviors attivi nella PE (**$S$**).
- **Come si legge**:
  - Una cella con **`Y`** (evidenziata in azzurro) indica che quel Behavior si è verificato all'interno di quella Process Execution.
  - Una cella con **`N`** indica che quel Behavior è assente in quella Process Execution.
- **Interazione e informazioni**:
  - **Cliccando sull'intestazione di una colonna (`B1 🔍`, `B2 🔍`...) o su una qualsiasi cella `Y`**, si apre istantaneamente il **Pop-up del Behavior** con il suo grafo strutturale e i suoi KPI.
  - È possibile ordinare le Process Execution per `TC` (dalla più rapida alla più lenta o viceversa) o per numero di behaviors attivi `S`, così da individuare subito gli ordini anomali o più complessi.

#### B. Grafico di Distribuzione dei Behaviors per TC Medio — *A destra*
- **Che cos'è**: È un istogramma combinato con una **curva di densità Gaussiana** calcolato **direttamente sui Behaviors** (e non sulle singole PE).
- **Come si legge**:
  - **Asse Orizzontale (X)**: rappresenta il **Tempo di Completamento Medio ($TC$)** associato ai Behaviors. Più ci si sposta a destra, più i Behaviors sono associati a esecuzioni lente.
  - **Asse Verticale (Y)**: rappresenta **quanti Behaviors** cadono in ciascun intervallo di tempo.
  - **Le 3 Linee Verticali Tratteggiate** e i **3 Colori** dividono i Behaviors in tre coorti in base alla soglia impostata sulle code (es. `20%` $\rightarrow$ `10%` coda sinistra + `10%` coda destra):
    1. 🟢 **Zona 1 — Behaviors Veloci (TC Sotto Media)**: comportamenti associati ai tempi di completamento più rapidi.
    2. 🟡 **Zona 2 — Behaviors Standard (TC In Media)**: comportamenti che rappresentano il flusso operativo ordinario dell'azienda.
    3. 🔴 **Zona 3 — Behaviors Lenti / Colli di Bottiglia (TC Sopra Media)**: comportamenti critici associati a forti rallentamenti (es. solleciti di pagamento, riordini merce, consegne fallite).
- **Che informazioni dà**: Permette di capire se i rallentamenti del processo sono concentrati in pochi Behaviors estremi (coda destra rossa) e di **filtrare con un click** una o più fasce per passare alla **Lista dei Behaviors**.

---

### 📋 2. Schermata 2 — Lista dei Behaviors e Confronto Strutturale

Accessibile cliccando su una barra del grafico di distribuzione, sul pulsante *"Vedi Lista Behaviors Filtrati"* o sulla seconda scheda in alto:

- **Tabella Visuale dei Behaviors**: elenca i Behaviors appartenenti alle fasce selezionate (`Veloci`, `Medi`, `Lenti`) mostrando per ciascuno:
  - **Sequenza sintetica delle attività** e **Oggetti OCEL coinvolti** (`orders`, `items`, `packages`);
  - **Barra di Supporto ($S$)**: volume e percentuale di Process Execution in cui il Behavior è presente;
  - **$TC$ Medio (con Behavior)** vs **$TC_{comp}$ (senza Behavior)**;
  - **Impatto su TC ($TC_{comp} - TC$)**:
    - Se $TC_{comp} - TC > 0$ ($\Rightarrow TC < TC_{comp}$): indicato in verde (**`⚡ Velocizza`**), significa che quando questo Behavior è presente il processo termina mediamente prima.
    - Se $TC_{comp} - TC < 0$ ($\Rightarrow TC > TC_{comp}$): indicato in rosso (**`🐢 Rallenta`**), significa che la presenza di questo Behavior allunga il tempo di completamento (è un sintomo o causa di collo di bottiglia).
- **Confronto Diretto Side-by-Side**: spuntando 2 o più Behaviors con le checkbox e cliccando su **`⚖️ Confronta Selezionati`**, i rispettivi grafi vengono mostrati affiancati a tutta larghezza, colorando in **verde le attività in comune**, in **giallo le attività esclusive** e riportando l'**Indice di Jaccard** (quante volte i Behaviors avvengono insieme nelle stesse PE).

---

### 🔍 Pop-up Modale — Grafo Diretto Esplicito del Behavior

Cliccando su qualsiasi Behavior (dalla Situation Table, dalla Lista Behaviors o dalle Mappe Visive) si apre il **Pop-up del Behavior**, progettato per essere immediatamente comprensibile anche a chi non conosce il formalismo delle Reti di Petri:

- **Grafo Diretto delle Attività e degli Oggetti (DAG Esplicito)**:
  - **Riquadri (Nodi)**: rappresentano le **Attività** del processo (es. `PICK ITEM`, `CREATE PACKAGE`, `SEND PACKAGE`). Sotto il nome dell'attività sono esplicitati in chiaro gli oggetti coinvolti e la loro molteplicità: **`singolo (1)`** se l'attività opera su un solo oggetto di quel tipo, **`molti (*)`** se opera su un insieme di oggetti (es. più articoli `items` impacchettati in un singolo pacco `packages`).
  - **Frecce Colorate (Archi)**: rappresentano il **flusso/passaggio degli oggetti** da un'attività alla successiva (es. `items [1 ➔ *]`, `packages [1 ➔ 1]`). Lo spessore maggiorato evidenzia i flussi multi-oggetto (`*`), mentre il colore distingue il tipo di oggetto (`orders`, `items`, `packages`).
  - **Controlli Zoom Dedicati (`➕`, `➖`, `🎯 Ricentra`)**: lo zoom con la rotella del mouse è disattivato per evitare zoom accidentali durante lo scorrimento della pagina; i pulsanti in alto a destra nel grafo permettono di ingrandire o ricentrare il grafo con un click.
- **Anello delle Fasce (Donut Chart)**: in basso a destra nel pop-up, un cerchio vuoto all'interno con bordo colorato (`verde / giallo / rosso`) mostra la ripartizione percentuale delle PE di quel Behavior tra tempi bassi, medi e alti.

---

### 🕸️ 3. Schermata 3 — Mappa Visiva & Relazioni tra Behaviors (Executive Visual Analytics)

Questa schermata sostituisce le tabelle numeriche con **due visualizzazioni ad alto impatto grafico** pensate per un'analisi immediata da parte del management / CEO:

#### Grafico 1 (A sinistra): 🎯 Grafo Focale delle Relazioni tra Behaviors (Effetto Domino sul TC)
- **Che cos'è**: È un **grafo focale (Ego-Network a 2 colonne)** che pone a sinistra il **Behavior Centrale selezionato** e a destra i **Top Behaviors che si verificano più frequentemente insieme a lui** nelle stesse Process Execution.
- **Come si legge (Blocchi e Frecce)**:
  1. **Colore dei Blocchi = Fascia di Tempo di Completamento ($TC$) del Behavior**:
     - 🟢 **Verde**: Behavior Veloce (*Sotto media*)
     - 🟡 **Giallo**: Behavior Standard (*In media*)
     - 🔴 **Rosso**: Behavior Lento / Collo di Bottiglia (*Sopra media*)
  2. **Colore delle Frecce = Effetto Combinato ("Effetto Domino") sul TC**:
     - 🔴 **Freccia Rossa**: quando il Behavior centrale e il Behavior collegato avvengono **insieme** nella stessa Process Execution, il Tempo di Completamento medio **peggiora ulteriormente** (la loro combinazione rallenta ancora di più il processo).
     - 🔵 **Freccia Blu**: quando i due Behaviors avvengono insieme, il Tempo di Completamento **rimane stabile o migliora** rispetto al Behavior centrale.
  3. **Spessore della Freccia e Percentuale (`% insieme`)**: indica in quale percentuale delle esecuzioni del Behavior centrale compare anche il Behavior collegato.
- **Interazione**:
  - **Cliccando su uno dei blocchi collegati a destra**, quel Behavior passa al centro del Grafo Focale per esplorarne i legami.
  - **Cliccando sul blocco centrale a sinistra** (o sul bottone *"🔍 Grafo Attività"*), si apre il Pop-up con il Grafo delle Attività del Behavior.

#### Grafico 2 (A destra): 🫧 Mappa Strategica a Bolle (Matrice a 4 Quadranti: TC vs Supporto)
- **Che cos'è**: È un **Bubble Chart strategico** diviso in **4 quadranti colorati** da due linee tratteggiate (la linea verticale è il **TC Medio**, la linea orizzontale è il **Supporto Medio**).
- **Come si legge**:
  - **Asse Orizzontale (X)**: Tempo di Completamento Medio ($TC$). Più una bolla è a **destra**, più il Behavior è **lento**.
  - **Asse Verticale (Y) e Raggio della Bolla**: Supporto ($S$). Più una bolla è **in alto e grande**, più il Behavior è **frequente**.
- **I 4 Quadranti Decisionali per il CEO**:
  1. 🚨 **Quadrante In Alto a Destra (Sfondo Rosso) — *Colli di Bottiglia Critici (Frequenti & Lenti)***:
     - Contiene i Behaviors con **alto supporto e alto tempo di completamento**. Sono la **priorità assoluta di intervento** per il CEO, perché rallentano un volume elevato di ordini.
  2. 🚀 **Quadrante In Alto a Sinistra (Sfondo Verde) — *Pilastri Veloci (Frequenti & Rapidi)***:
     - Contiene i Behaviors frequenti che mantengono tempi bassi. Rappresentano la spina dorsale efficiente del processo aziendale.
  3. ⚠️ **Quadrante In Basso a Destra (Sfondo Giallo/Ambra) — *Anomalie Lente (Rari & Lenti)***:
     - Contiene i Behaviors con tempi molto alti ma basso supporto. Rappresentano **eccezioni procedurali o casi patologici rari** (es. doppi solleciti o consegne fallite ripetute): gravi quando accadono, ma meno impattanti sul volume globale rispetto al quadrante in alto a destra.
  4. 💡 **Quadrante In Basso a Sinistra (Sfondo Azzurro) — *Rapidi Rari (Nicchia)***:
     - Varianti rapide poco frequenti (*fast-track* specifici).
- **Interazione**: I pulsanti filtro sopra i grafici (`🟢 Veloci`, `🟡 Medi`, `🔴 Colli di Bottiglia`) permettono di isolare con un click solo una categoria di Behaviors su entrambe le mappe; cliccando su qualsiasi bolla si apre il Pop-up del Behavior.

---

### 🎛️ 4. Schermata 4 — Esplorazione dei Livelli di Astrazione ($\gamma$)

- Mostra per ciascun tipo di oggetto del log OCEL (es. `items`, `orders`, `packages`) la gerarchia degli attributi disponibili (es. `id` $\rightarrow$ `price` $\rightarrow$ `price_band` $\rightarrow$ `type`).
- Riporta la tabella comparativa di tutte le configurazioni $\gamma$ esplorate dal miner, indicando il numero di Behaviors estratti, le classi di equivalenza ($K$) e la percentuale di compressione, permettendo di cambiare configurazione attiva con un click.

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
- Utilizzare per i KPI (es. TC_comp) la stessa "nomenclatura" usata nel tool loro e, credo, riportati anche sul paper (es. $\overline{TC}$). Per spiegare si può aggiungere la descrizione del KPI passando sopra alla cella con il titolo del KPI (hover) facendola uscire come una nuvoletta.

- Rendere la barra laterale per filtrare chiudibile e apribile (come succede per quella laterale a sinistra) così da dare un focus maggiore sulla parte centrale (tabelle, grafi)

- Aggiungere la percentuale di supporto come KPI dei behaviors. Infatti è utile vedere quei behaviors che in percentuale occorrono, per esempio, nelle PE più veloci. Facendo un esempio: un behavior potrebbe avere un supporto in valore assoluto di 100 per la fascia sotto media ma anche un supporto di 1900 per la fascia media perché è un behavior che compare in tutte le PE. Allora è più interessante sapere di un behavior che su un supporto totale di 50, 30 è nella fascia sotto media

- Ottimizzare l'uso degli input nei filtri (es. utilizzare un slider piuttosto che una casella di input per decidere la soglia)