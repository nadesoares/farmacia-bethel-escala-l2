# Regras de Negócio e Diretrizes da Escala 5x2 — Farmácia Bethel (Loja 2)

Este documento descreve as regras oficiais do regime exclusivo **5x2** da **Loja 2 (L2)** válido a partir de **Dezembro/2026** (meses anteriores permanecem preservados como histórico).

---

## 1. Equipe Fixa, Duplas e Plantonista
- **4 Balconistas Fixos**:
  - **Novatos**: Lívia e Matheus.
  - **Experientes**: Natália e Salete.
- **Duplas Preferenciais**: `Lívia + Natália` (Dupla A) e `Matheus + Salete` (Dupla B).
- **Duplas Alternativas Permitidas**: `Lívia + Salete` e `Matheus + Natália` (sempre combinando **1 novato + 1 experiente**).
- **Plantonista (identificado pela função, independente do nome)**: de **Sexta a Domingo**, quando houver **menos de 3 fixos trabalhando** na data, o plantonista disponível entra automaticamente no **Intermediário (`07h–11h` e `16h–20h`, intervalo `11h–16h`)**. Com `3` ou mais fixos, não entra automaticamente. De Segunda a Quinta nunca entra automaticamente. Retiradas e ajustes manuais por data são preservados.
- **Sexo obrigatório no cadastro**: escolha explícita de `Masculino` ou `Feminino` validada ao salvar (cadastros antigos pendentes não sofrem inferência pelo nome e mantêm domingos alternados enquanto pendentes).

---

## 2. Distribuição por Quantidade de Pessoas Trabalhando no Dia
Ordem: **Abertura / Intermediário / Fechamento** (descontando folgas e férias):
- **2 pessoas** → `1 / 0 / 1` (inclusive sábado e domingo)
- **3 pessoas** → `1 / 1 / 1`
- **4 pessoas** → `2 / 0 / 2`
- **5 pessoas** → `2 / 1 / 2`
- **6 pessoas** → `2 / 2 / 2`

---

## 3. Turnos e Intervalos
- **Abertura (1º Turno)**: `07:00 às 16:00` (8h líquidas)
  - 1 pessoa: almoço `13:00 às 14:00`.
  - 2 pessoas: `11:00 às 12:00` e `12:00 às 13:00`.
- **Intermediário (2º Turno)**: `07:00 às 11:00` e `16:00 às 20:00` (intervalo `11:00 às 16:00`, 8h líquidas). Cobre a janta das `17:00 às 18:00` quando presente.
- **Fechamento (3º Turno)**: `13:00 às 22:00` (8h líquidas)
  - 1 pessoa: janta `17:00 às 18:00`.
  - 2 pessoas: `17:00 às 18:00` e `18:00 às 19:00`.

---

## 4. Rodízio Semanal Contínuo (Segunda a Domingo)
- Semana comum: **5 dias de 8h (40h)** + **2 folgas** (1 entre Terça e Sexta + 1 no fim de semana).
- **Segunda comum**: os 4 trabalham (`2 Abertura / 2 Fechamento`).
- **Sábado e Domingo**: a dupla de referência do fechamento da segunda trabalha no sábado e folga no domingo; a outra folga no sábado e trabalha no domingo. Na semana seguinte, inverte (**domingos sempre A, B, A, B** para todos, inclusive na virada do mês/ano e mesmo com Carlos escalado).
- **Terça a Sexta**: 3 titulares (Abertura, Intermediário, Fechamento) + 1 cobertura. Na semana seguinte avança `Abertura → Intermediário → Fechamento → Cobertura → Abertura`.

---

## 5. Folgas, Feriados, Aniversários e Férias
- **Folgas Ter–Sex**: 1 pessoa por dia avançando `Terça → Quarta → Quinta → Sexta → Terça`.
- **Feriado na Segunda**: se ninguém estiver de folga na segunda, transfere a folga de dia útil de 1 pessoa para a segunda (apenas naquela semana).
- **Aniversário**: se cair em folga, mantém; se cair em dia de trabalho, transfere a folga de dia útil da semana para o aniversário e preserva a outra folga.
- **Férias**: primeiro e último dia inclusivos; exibidas em **vermelho riscado** na linha do meio (2º turno), redistribuindo os disponíveis.
- **Folgas**: exibidas em **verde riscado** no turno previsto (inclusive sábado e domingo), sem contar como trabalho.

---

## 6. Avisos Informativos (Admin)
- **Aviso A — Domingos Consecutivos**: avisa já no 2º domingo seguido (cruzando meses) e informa quando excede o limite individual (`F` / pendente: domingos alternados; `M`: pelo menos 1 folga a cada 3 domingos).
- **Aviso B — Menos de 2 Folgas na Semana**: conta apenas folgas explicitamente registradas (diferenciando dia trabalhado, folga explícita, férias, dia gerado sem atribuição e parte da semana ainda não gerada).
- **Aviso C — Mais de 40h na Semana**: soma em minutos descontando intervalos; `40h00` não avisa, `42h01+` dispara aviso (Carlos permanece no regime de plantões).
- **Anti-duplicidade por Data (Bloqueante)**: cada funcionário só pode aparecer 1 vez por data (considerando Abertura, Intermediário, Fechamento, folga e férias), validado tanto no arrastar e soltar quanto no modal de edição do dia.
- **Aviso de 6º Dia de Trabalho (Informativo)**: avisa se um fixo ficar escalado em 6 ou 7 datas distintas de trabalho na semana Segunda–Domingo (mesmo com carga <= 40h), permitindo salvar e retirando o aviso ao voltar para 5 dias.
- **Preservação de Turnos Manuais**: a distribuição padrão vale na geração automática; ajustes manuais de turnos dos fixos são preservados ao salvar, reabrir e recarregar (o recálculo automático do plantonista altera apenas o próprio plantonista).


## 6. Aba Detalhado, Horários Livres e Cobertura da Farmácia
- **Aba Detalhado (semanal)**: exibe uma semana por vez (Domingo a Sábado no Admin e no Público, mantendo o cálculo semanal 5x2 de Segunda a Domingo no rodapé ("Resumo da escala · Seg DD/MM a Dom DD/MM") e nos avisos) com nomes, horários e intervalos visíveis diretamente dentro de cada dia, destaque discreto em Hoje e suporte à virada de mês e ano.
- **Horários Livres com Precisão de Minutos**: cada colaborador aceita modo Contínuo (entrada, intervalo, retorno, saída) ou 2 Períodos (turno quebrado), permitindo períodos consecutivos (ex.: 13:00 → 13:00 sem sobreposição nem lacuna) e bloqueando sobreposições ou ordem inválida.
- **Cobertura da Farmácia (Admin)**: valida cobertura minuto a minuto durante o expediente (padrão 07:00 às 22:00 ou horário específico da data), contando fixos e plantonistas ativos, descontando intervalos, lacunas de turno quebrado, folgas e férias. Exibe prévia antes de salvar e aviso no próprio dia da aba Detalhado (somente Admin, permitindo salvar).

- **Resumo Mensal e Resumo da Semana (Admin)**: o rodapé do Calendário exibe dias trabalhados, folgas explícitas e selo de Férias por pessoa; o rodapé do Detalhado exibe horas líquidas, folgas da semana (omitindo folgas zeradas do plantonista), selo de Férias, indicador de Semana incompleta para totais parciais, destaque por toque no colaborador e detalhe das horas com limite de aviso em **42h** (42h00 normal; 42h01 destaca em vermelho e informa o excedente, preservando a geração padrão de 5×8h = 40h).
