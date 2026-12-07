/**
 * SCHEDULER.JS - Motor da Loja 2 (L2): Regime Exclusivo 5x2 (a partir de 2026-12)
 * Etapa 1: Regime antigo 6x1 retirado; base exclusiva 5x2 pronta para regras detalhadas da Etapa 2.
 */
class PharmacyScheduler {
  constructor(store) {
    this.store = store;
    this.storeId = 'loja2';
    this.regime = '5x2';
    this.effectiveFromYearMonth = '2026-12';
  }

  isProtectedHistoricalMonth(yearMonthKey) {
    return Boolean(yearMonthKey && yearMonthKey < this.effectiveFromYearMonth);
  }

  generateMonthSchedule(year, month) {
    const yearMonthKey = `${year}-${String(month).padStart(2, '0')}`;

    if (this.isProtectedHistoricalMonth(yearMonthKey)) {
      throw new Error('Meses anteriores a Dezembro/2026 são histórico preservado e não podem ser regenerados.');
    }

    return this.generateFiveByTwoSchedule(year, month);
  }

  generateFiveByTwoSchedule(year, month) {
    const yearMonthKey = `${year}-${String(month).padStart(2, '0')}`;
    const rawActiveEmployees = this.store.getMonthEmployees(yearMonthKey);
    const selectedEmployeeIds = this.store.getMonthSelectedEmployeeIds(yearMonthKey);
    if (rawActiveEmployees.length === 0) {
      throw new Error('Nenhum funcionário ativo selecionado para a escala deste mês.');
    }

    // Deduplica funcionários ativos selecionados por nome sanitizado
    const uniqueEmployeesMap = new Map();
    rawActiveEmployees.forEach(emp => {
      const cleanName = (emp.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
      if (cleanName && !uniqueEmployeesMap.has(cleanName)) {
        uniqueEmployeesMap.set(cleanName, { ...emp, name: (emp.name || '').trim().toUpperCase() });
      }
    });

    const activeEmployees = Array.from(uniqueEmployeesMap.values());
    const regularEmps = activeEmployees.filter(e => e.prefShift !== 'PLANTONISTA');
    const plantonistas = activeEmployees.filter(e => e.prefShift === 'PLANTONISTA');
    const empsList = regularEmps.length > 0 ? regularEmps : activeEmployees;

    const daysInMonth = new Date(year, month, 0).getDate();
    const daysSchedule = {};

    // Base estrutural 5x2 da Etapa 1 (regras completas de turnos, duplas e folgas serão concluídas na Etapa 2)
    const epochMonday = new Date(2026, 10, 30); // Segunda-feira 30/11/2026 (semana de entrada de Dez/2026)

    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, month - 1, day);
      const dayOfWeek = date.getDay(); // 0=Dom, 1=Seg, ..., 5=Sex, 6=Sáb
      const dayKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const slots = [[], [], []];

      const diffToMon = (dayOfWeek === 0 ? 6 : dayOfWeek - 1);
      const mondayDate = new Date(year, month - 1, day - diffToMon);
      const daysDiff = Math.round((mondayDate - epochMonday) / (24 * 60 * 60 * 1000));
      const globalWeekIdx = Math.floor(daysDiff / 7);
      const isEvenWeek = (globalWeekIdx % 2 === 0);

      // Base 5x2 provisória da Etapa 1: 5 dias úteis (Seg-Sex) divididos entre 1º e 3º turno, 2 folgas semanais (Sáb-Dom)
      if (dayOfWeek >= 1 && dayOfWeek <= 5) {
        const half = Math.ceil(empsList.length / 2);
        const groupA = empsList.slice(0, half);
        const groupB = empsList.slice(half);
        const t1Group = isEvenWeek ? groupA : groupB;
        const t3Group = isEvenWeek ? groupB : groupA;

        t1Group.forEach(e => slots[0].push({ employeeName: e.name, color: 'NORMAL' }));
        t3Group.forEach(e => slots[2].push({ employeeName: e.name, color: 'NORMAL' }));
      }

      // Plantonistas entram apenas quando possuírem dias explicitamente marcados no cadastro (sem inclusão automática)
      plantonistas.forEach(p => {
        const pName = (p.name || '').trim().toUpperCase();
        const pDays = Array.isArray(p.onCallDays) ? p.onCallDays : (Array.isArray(p.plantaoDays) ? p.plantaoDays : []);
        const dayStrMap = { 5: 'FRI', 6: 'SAT', 0: 'SUN' };
        if (dayStrMap[dayOfWeek] && pDays.includes(dayStrMap[dayOfWeek])) {
          const shiftVal = p.onCallShift || p.plantaoShift || '2';
          const shiftIdx = (shiftVal === '3' ? 2 : (shiftVal === '2' ? 1 : 0));
          slots[shiftIdx].push({ employeeName: pName, color: (dayOfWeek === 0 || dayOfWeek === 6) ? 'RED' : 'NORMAL' });
        }
      });

      this.enforceShiftPreferences(slots, dayOfWeek, empsList);

      // Aplicação automática de férias no dia (2º Turno em vermelho riscado)
      const vacEmpsToday = activeEmployees.filter(e => this.store.isEmployeeOnVacationOnDate && this.store.isEmployeeOnVacationOnDate(e, dayKey));
      if (vacEmpsToday.length > 0) {
        const vacNames = new Set(vacEmpsToday.map(e => (e.name || '').trim().toUpperCase()));
        slots[0] = slots[0].filter(w => !vacNames.has((w.employeeName || '').trim().toUpperCase()));
        slots[1] = slots[1].filter(w => !vacNames.has((w.employeeName || '').trim().toUpperCase()));
        slots[2] = slots[2].filter(w => !vacNames.has((w.employeeName || '').trim().toUpperCase()));

        vacEmpsToday.forEach(ve => {
          slots[1].push({ employeeName: ve.name, color: 'RED', isVacation: true });
        });
      }

      daysSchedule[dayKey] = {
        dayNumber: day,
        dayOfWeek: dayOfWeek,
        slots: slots.map(turnWorkers => ({ workers: turnWorkers }))
      };
    }

    return {
      yearMonth: yearMonthKey,
      year: year,
      month: month,
      storeId: this.storeId,
      regime: this.regime,
      selectedEmployeeIds: selectedEmployeeIds,
      generatedAt: new Date().toISOString(),
      days: daysSchedule
    };
  }

  enforceShiftPreferences(slots, dayOfWeek, empsList) {
    if (!empsList || empsList.length === 0) return;

    empsList.forEach(emp => {
      if (!emp || !emp.prefShift || emp.prefShift === 'NONE' || emp.prefShift === 'PLANTONISTA') return;

      const empName = (emp.name || '').trim().toUpperCase();
      let currentSlotIdx = -1;
      let workerObj = null;

      for (let s = 0; s < 3; s++) {
        const foundIdx = slots[s].findIndex(w => (w.employeeName || '').trim().toUpperCase() === empName);
        if (foundIdx !== -1) {
          currentSlotIdx = s;
          workerObj = slots[s][foundIdx];
          break;
        }
      }

      if (currentSlotIdx === -1) return;

      let targetSlotIdx = -1;
      if (emp.prefShift === 'NIGHT_WEEKDAY') {
        if (dayOfWeek >= 1 && dayOfWeek <= 4) targetSlotIdx = 2;
        else if (dayOfWeek === 5) targetSlotIdx = 0;
      } else if (emp.prefShift === 'SHIFT_1') {
        targetSlotIdx = 0;
      } else if (emp.prefShift === 'SHIFT_2') {
        targetSlotIdx = 1;
      } else if (emp.prefShift === 'SHIFT_3') {
        targetSlotIdx = 2;
      }

      if (targetSlotIdx !== -1 && targetSlotIdx !== currentSlotIdx) {
        const idxInCurrent = slots[currentSlotIdx].findIndex(w => (w.employeeName || '').trim().toUpperCase() === empName);
        if (idxInCurrent !== -1) {
          slots[currentSlotIdx].splice(idxInCurrent, 1);
        }

        let swapped = false;
        for (let i = 0; i < slots[targetSlotIdx].length; i++) {
          const targetWorker = slots[targetSlotIdx][i];
          const targetEmp = empsList.find(e => (e.name || '').trim().toUpperCase() === (targetWorker.employeeName || '').trim().toUpperCase());
          if (!targetEmp || targetEmp.prefShift === 'NONE') {
            const [movedTarget] = slots[targetSlotIdx].splice(i, 1);
            slots[currentSlotIdx].push(movedTarget);
            slots[targetSlotIdx].push(workerObj);
            swapped = true;
            break;
          }
        }

        if (!swapped) {
          slots[targetSlotIdx].push(workerObj);
        }
      }
    });
  }
}

const scheduler = new PharmacyScheduler(window.store);
window.scheduler = scheduler;
