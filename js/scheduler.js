/**
 * SCHEDULER.JS - Motor Oficial da Loja 2 (L2): Regime Exclusivo 5x2 (a partir de 2026-12)
 * Inclui:
 * - L2ScheduleRules: horários, intervalos, distribuição por efetivo e cálculo em minutos
 * - PharmacyScheduler: geração 5x2 com duplas novato+experiente, rodízio semanal contínuo,
 *   titulares + cobertura, folgas Ter-Sex, feriados, aniversários, férias e plantões de Carlos
 * - L2ScheduleValidator: avisos informativos A (Domingos Consecutivos), B (<2 Folgas) e C (>40h)
 */
const L2ScheduleRules = {
  STORE_ID: 'loja2',
  REGIME: '5x2',
  EFFECTIVE_FROM: '2026-12',
  WEEKLY_LIMIT_MINUTES: 40 * 60, // 2400 minutos (40h00 exatas não disparam aviso; 40h01 dispara)

  normalizeName(name) {
    return String(name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase();
  },

  isNoviceEmployee(emp) {
    if (!emp) return false;
    if (emp.experienceLevel === 'NOVICE') return true;
    if (emp.experienceLevel === 'EXPERIENCED') return false;
    const roleNorm = this.normalizeName(emp.role || '');
    if (roleNorm.includes('NOVAT')) return true;
    if (roleNorm.includes('EXPERIEN')) return false;
    const n = this.normalizeName(emp.name);
    return n.includes('LIVIA') || n.includes('MATHEUS');
  },

  isExperiencedEmployee(emp) {
    if (!emp) return false;
    if (emp.experienceLevel === 'EXPERIENCED') return true;
    if (emp.experienceLevel === 'NOVICE') return false;
    const roleNorm = this.normalizeName(emp.role || '');
    if (roleNorm.includes('EXPERIEN')) return true;
    if (roleNorm.includes('NOVAT')) return false;
    const n = this.normalizeName(emp.name);
    return n.includes('NATALIA') || n.includes('SALETE');
  },

  isPlantonista(emp) {
    if (!emp) return false;
    return emp.prefShift === 'PLANTONISTA' || this.normalizeName(emp.role || '') === 'PLANTONISTA';
  },

  isWorkerDayOff(w) {
    if (!w) return false;
    return Boolean(w.isDayOff || w.color === 'GREEN');
  },

  isWorkerVacation(w) {
    if (!w) return false;
    return Boolean(w.isVacation);
  },

  isWorkerWorking(w) {
    if (!w || !w.employeeName || !String(w.employeeName).trim()) return false;
    return !this.isWorkerDayOff(w) && !this.isWorkerVacation(w);
  },

  parseTimeToMinutes(hhmm) {
    if (!hhmm || typeof hhmm !== 'string') return null;
    const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (h < 0 || h > 24 || min < 0 || min > 59) return null;
    return h * 60 + min;
  },

  formatMinutesToLabel(totalMinutes) {
    const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (m === 0) return `${h}h`;
    return `${h}h${String(m).padStart(2, '0')}`;
  },

  formatShortTime(hhmm) {
    if (!hhmm) return '';
    const m = String(hhmm).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return hhmm;
    const h = m[1].padStart(2, '0');
    const min = m[2];
    return min === '00' ? `${h}h` : `${h}h${min}`;
  },

  formatDateBrShort(isoDate) {
    if (!isoDate) return '';
    const [y, m, d] = isoDate.split('-');
    return `${d}/${m}`;
  },

  formatIsoDate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  },

  parseIsoDate(isoDate) {
    const [y, m, d] = String(isoDate).split('-').map(Number);
    return new Date(y, m - 1, d);
  },

  getMondayOfWeek(dateObj) {
    const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    const dow = d.getDay();
    const diffToMon = (dow === 0 ? 6 : dow - 1);
    d.setDate(d.getDate() - diffToMon);
    return d;
  },

  getWeekDates(mondayDate) {
    const list = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(mondayDate.getFullYear(), mondayDate.getMonth(), mondayDate.getDate() + i);
      list.push({
        date: d,
        dateKey: this.formatIsoDate(d),
        dayOfWeek: d.getDay(),
        dayNumber: d.getDate(),
        year: d.getFullYear(),
        month: d.getMonth() + 1
      });
    }
    return list;
  },

  getDistributionCounts(workingCount) {
    if (workingCount <= 0) return [0, 0, 0];
    if (workingCount === 1) return [1, 0, 0];
    if (workingCount === 2) return [1, 0, 1];
    if (workingCount === 3) return [1, 1, 1];
    if (workingCount === 4) return [2, 0, 2];
    if (workingCount === 5) return [2, 1, 2];
    if (workingCount === 6) return [2, 2, 2];
    const open = Math.ceil((workingCount - 2) / 2);
    const close = workingCount - 2 - open;
    return [open, 2, close];
  },

  getDefaultShiftSpec(turnIndex, positionInTurn = 0, totalWorkingInTurn = 1, hasIntermediario = false) {
    if (turnIndex === 0) {
      // Abertura: 07h às 16h
      if (totalWorkingInTurn <= 1) {
        return {
          shiftType: 'ABERTURA',
          periods: [{ start: '07:00', end: '16:00' }],
          breakStart: '13:00',
          breakEnd: '14:00',
          breakLabel: 'Almoço 13h–14h'
        };
      }
      const isFirst = (positionInTurn % 2 === 0);
      return {
        shiftType: 'ABERTURA',
        periods: [{ start: '07:00', end: '16:00' }],
        breakStart: isFirst ? '11:00' : '12:00',
        breakEnd: isFirst ? '12:00' : '13:00',
        breakLabel: isFirst ? 'Almoço 11h–12h' : 'Almoço 12h–13h'
      };
    }

    if (turnIndex === 1) {
      // Intermediário: 07h às 11h e 16h às 20h (intervalo 11h às 16h = 8h trabalhadas)
      return {
        shiftType: 'INTERMEDIARIO',
        periods: [
          { start: '07:00', end: '11:00' },
          { start: '16:00', end: '20:00' }
        ],
        breakStart: '11:00',
        breakEnd: '16:00',
        breakLabel: 'Intervalo 11h–16h',
        coversDinnerBreak: true
      };
    }

    // Fechamento: 13h às 22h
    if (totalWorkingInTurn <= 1) {
      return {
        shiftType: 'FECHAMENTO',
        periods: [{ start: '13:00', end: '22:00' }],
        breakStart: '17:00',
        breakEnd: '18:00',
        breakLabel: hasIntermediario ? 'Janta 17h–18h (coberta pelo Interm.)' : 'Janta 17h–18h',
        dinnerCoveredByIntermediario: Boolean(hasIntermediario)
      };
    }
    const isFirst = (positionInTurn % 2 === 0);
    return {
      shiftType: 'FECHAMENTO',
      periods: [{ start: '13:00', end: '22:00' }],
      breakStart: isFirst ? '17:00' : '18:00',
      breakEnd: isFirst ? '18:00' : '19:00',
      breakLabel: isFirst
        ? (hasIntermediario ? 'Janta 17h–18h (coberta pelo Interm.)' : 'Janta 17h–18h')
        : 'Janta 18h–19h',
      dinnerCoveredByIntermediario: Boolean(isFirst && hasIntermediario)
    };
  },

  computeWorkerNetMinutes(worker, turnIndex = 0) {
    if (!this.isWorkerWorking(worker)) return 0;

    if (Array.isArray(worker.periods) && worker.periods.length > 0) {
      let grossMinutes = 0;
      for (const p of worker.periods) {
        const s = this.parseTimeToMinutes(p?.start);
        const e = this.parseTimeToMinutes(p?.end);
        if (s !== null && e !== null && e > s) {
          grossMinutes += (e - s);
        }
      }
      if (grossMinutes > 0) {
        // Quando há apenas 1 período contínuo (ex.: 07:00-16:00 ou 13:00-22:00), desconta o intervalo (almoço/janta) se dentro do período.
        // Quando há 2 períodos (ex.: Intermediário 07:00-11:00 e 16:00-20:00), o intervalo 11:00-16:00 já está fora dos períodos.
        if (worker.periods.length === 1 && worker.breakStart && worker.breakEnd) {
          const pStart = this.parseTimeToMinutes(worker.periods[0].start);
          const pEnd = this.parseTimeToMinutes(worker.periods[0].end);
          const bStart = this.parseTimeToMinutes(worker.breakStart);
          const bEnd = this.parseTimeToMinutes(worker.breakEnd);
          if (pStart !== null && pEnd !== null && bStart !== null && bEnd !== null && bEnd > bStart) {
            const overlapStart = Math.max(pStart, bStart);
            const overlapEnd = Math.min(pEnd, bEnd);
            if (overlapEnd > overlapStart) {
              grossMinutes -= (overlapEnd - overlapStart);
            }
          }
        }
        return Math.max(0, grossMinutes);
      }
    }

    // Compatibilidade com registros antigos sem períodos explícitos: 8h líquidas (480 min)
    return 480;
  },

  describeWorkerSchedule(worker, turnIndex = 0) {
    if (!worker) return '';
    if (this.isWorkerVacation(worker)) return 'Férias (afastamento)';
    if (this.isWorkerDayOff(worker)) return 'Folga (não conta como trabalho)';

    let periods = worker.periods;
    let breakStart = worker.breakStart;
    let breakEnd = worker.breakEnd;
    if (!Array.isArray(periods) || periods.length === 0) {
      const def = this.getDefaultShiftSpec(turnIndex, 0, 1, false);
      periods = def.periods;
      breakStart = def.breakStart;
      breakEnd = def.breakEnd;
    }

    const periodsText = periods
      .map(p => `${this.formatShortTime(p.start)}–${this.formatShortTime(p.end)}`)
      .join(' e ');
    const netLabel = this.formatMinutesToLabel(this.computeWorkerNetMinutes({ ...worker, periods, breakStart, breakEnd }, turnIndex));
    const breakText = (breakStart && breakEnd)
      ? ` • Intervalo ${this.formatShortTime(breakStart)}–${this.formatShortTime(breakEnd)}`
      : '';
    const partialTag = worker.isPartialPlantao ? ' (Plantão parcial)' : '';
    return `${periodsText}${breakText} (${netLabel})${partialTag}`;
  },

  recalculateDayIntervals(normalizedSlots) {
    if (!Array.isArray(normalizedSlots) || normalizedSlots.length < 3) return normalizedSlots;

    const workingInterm = (normalizedSlots[1] || []).filter(w => this.isWorkerWorking(w));
    const hasIntermediario = workingInterm.some(w => !w.isPartialPlantao || this.coversTimeWindow(w, '17:00', '18:00'));

    for (let t = 0; t < 3; t++) {
      const list = normalizedSlots[t] || [];
      const workingList = list.filter(w => this.isWorkerWorking(w) && !w.isPartialPlantao);
      const totalWorking = workingList.length;

      let workPos = 0;
      list.forEach(w => {
        if (!this.isWorkerWorking(w)) {
          w.periods = [];
          w.breakStart = null;
          w.breakEnd = null;
          w.breakLabel = this.isWorkerVacation(w) ? 'Férias' : 'Folga';
          return;
        }
        if (w.customTime || w.isPartialPlantao) {
          // Mantém o horário/intervalo personalizado lançado manualmente (ou plantão parcial de Carlos)
          if (Array.isArray(w.periods) && w.periods.length > 0) {
            if (w.breakStart && w.breakEnd) {
              w.breakLabel = `Intervalo ${this.formatShortTime(w.breakStart)}–${this.formatShortTime(w.breakEnd)}`;
            } else {
              w.breakLabel = w.isPartialPlantao ? 'Plantão parcial' : 'Sem intervalo';
            }
          }
          return;
        }

        const spec = this.getDefaultShiftSpec(t, workPos, totalWorking, hasIntermediario);
        w.shiftType = spec.shiftType;
        w.periods = spec.periods;
        w.breakStart = spec.breakStart;
        w.breakEnd = spec.breakEnd;
        w.breakLabel = spec.breakLabel;
        if (spec.coversDinnerBreak) w.coversDinnerBreak = true;
        else delete w.coversDinnerBreak;
        if (spec.dinnerCoveredByIntermediario) w.dinnerCoveredByIntermediario = true;
        else delete w.dinnerCoveredByIntermediario;
        workPos++;
      });
    }
    return normalizedSlots;
  },

  coversTimeWindow(worker, startHHMM, endHHMM) {
    if (!worker || !Array.isArray(worker.periods)) return false;
    const reqStart = this.parseTimeToMinutes(startHHMM);
    const reqEnd = this.parseTimeToMinutes(endHHMM);
    if (reqStart === null || reqEnd === null) return false;
    return worker.periods.some(p => {
      const s = this.parseTimeToMinutes(p?.start);
      const e = this.parseTimeToMinutes(p?.end);
      return s !== null && e !== null && s <= reqStart && e >= reqEnd;
    });
  },

  parseBirthdayDayMonth(birthdayStr) {
    if (!birthdayStr) return null;
    const bStr = String(birthdayStr).trim();
    let day = null;
    let month = null;
    if (bStr.includes('/')) {
      const parts = bStr.split('/');
      day = parseInt(parts[0], 10);
      month = parseInt(parts[1], 10);
    } else if (bStr.includes('-')) {
      const parts = bStr.split('-');
      if (parts.length === 3) {
        month = parseInt(parts[1], 10);
        day = parseInt(parts[2], 10);
      } else if (parts.length === 2) {
        month = parseInt(parts[0], 10);
        day = parseInt(parts[1], 10);
      }
    }
    if (!isNaN(day) && !isNaN(month) && day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return { day, month };
    }
    return null;
  },

  getHolidaysForYear(year) {
    if (typeof getBrazilianHolidays === 'function') {
      return getBrazilianHolidays(year);
    }
    // Fallback autônomo (para execução fora do navegador / testes Node)
    const holidays = {};
    const fixed = [
      { day: 1, month: 1, name: 'Confraternização Universal (Ano Novo)' },
      { day: 21, month: 4, name: 'Tiradentes' },
      { day: 1, month: 5, name: 'Dia Mundial do Trabalho' },
      { day: 7, month: 9, name: 'Independência do Brasil' },
      { day: 12, month: 10, name: 'Nossa Senhora Aparecida' },
      { day: 2, month: 11, name: 'Finados' },
      { day: 15, month: 11, name: 'Proclamação da República' },
      { day: 20, month: 11, name: 'Dia Nacional de Zumbi e da Consciência Negra' },
      { day: 25, month: 12, name: 'Natal' }
    ];
    fixed.forEach(f => {
      holidays[`${year}-${String(f.month).padStart(2, '0')}-${String(f.day).padStart(2, '0')}`] = f.name;
    });
    // Páscoa (Algoritmo Meeus/Jones/Butcher)
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const pMonth = Math.floor((h + l - 7 * m + 114) / 31);
    const pDay = ((h + l - 7 * m + 114) % 31) + 1;
    const easter = new Date(year, pMonth - 1, pDay);
    const addOff = (off, name) => {
      const dt = new Date(easter.getTime() + off * 86400000);
      holidays[this.formatIsoDate(dt)] = name;
    };
    addOff(-47, 'Carnaval');
    addOff(-2, 'Sexta-feira Santa (Paixão de Cristo)');
    addOff(0, 'Páscoa');
    addOff(60, 'Corpus Christi');
    return holidays;
  }
};

class PharmacyScheduler {
  constructor(store) {
    this.store = store;
    this.storeId = L2ScheduleRules.STORE_ID;
    this.regime = L2ScheduleRules.REGIME;
    this.effectiveFromYearMonth = L2ScheduleRules.EFFECTIVE_FROM;
    // Segunda-feira âncora (30/11/2026: semana que inaugura Dezembro/2026) garantindo sequência contínua na virada do mês e do ano
    this.epochMonday = new Date(2026, 10, 30);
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

  resolveTeamStructure(regularEmps) {
    const findByNorm = (needle) => regularEmps.find(e => L2ScheduleRules.normalizeName(e.name).includes(needle));
    const livia = findByNorm('LIVIA');
    const matheus = findByNorm('MATHEUS');
    const natalia = findByNorm('NATALIA');
    const salete = findByNorm('SALETE');

    if (regularEmps.length === 4 && livia && matheus && natalia && salete) {
      // Equipe fixa oficial L2:
      // Dupla A (preferencial): Lívia (novata) + Natália (experiente)
      // Dupla B (preferencial): Matheus (novato) + Salete (experiente)
      const pairA = [livia, natalia];
      const pairB = [matheus, salete];
      // Ordem canônica dos 4 para rodízio de titulares/cobertura e folgas Ter-Sex
      const ordered4 = [livia, matheus, natalia, salete];
      return { isStandardFour: true, pairA, pairB, ordered: ordered4 };
    }

    // Generalização para qualquer equipe: combina novato + experiente ao formar duplas
    const novatos = regularEmps.filter(e => L2ScheduleRules.isNoviceEmployee(e));
    const experientes = regularEmps.filter(e => !novatos.includes(e));
    const paired = [];
    const maxLen = Math.max(novatos.length, experientes.length);
    for (let i = 0; i < maxLen; i++) {
      if (novatos[i]) paired.push(novatos[i]);
      if (experientes[i]) paired.push(experientes[i]);
    }
    const ordered = paired.length === regularEmps.length ? paired : [...regularEmps];
    const pairA = ordered.slice(0, Math.ceil(ordered.length / 2));
    const pairB = ordered.slice(Math.ceil(ordered.length / 2));
    return { isStandardFour: ordered.length === 4, pairA, pairB, ordered };
  }

  formBalancedPairs(workers, pairA, pairB) {
    const list = [...workers];
    if (list.length <= 2) return [list, []];

    const namesSet = new Set(list.map(e => L2ScheduleRules.normalizeName(e.name)));
    const hasPairA = pairA.length === 2 && pairA.every(e => namesSet.has(L2ScheduleRules.normalizeName(e.name)));
    const hasPairB = pairB.length === 2 && pairB.every(e => namesSet.has(L2ScheduleRules.normalizeName(e.name)));
    if (list.length === 4 && hasPairA && hasPairB) {
      return [[...pairA], [...pairB]];
    }

    // Separa novatos e experientes para sempre combinar 1 novato + 1 experiente por dupla
    const novs = list.filter(e => L2ScheduleRules.isNoviceEmployee(e));
    const exps = list.filter(e => !novs.includes(e));
    const g1 = [];
    const g2 = [];
    const targetG1 = Math.ceil(list.length / 2);

    while (novs.length > 0 || exps.length > 0) {
      if (g1.length < targetG1) {
        if (novs.length > 0 && !g1.some(x => L2ScheduleRules.isNoviceEmployee(x))) {
          g1.push(novs.shift());
        } else if (exps.length > 0) {
          g1.push(exps.shift());
        } else if (novs.length > 0) {
          g1.push(novs.shift());
        }
      } else {
        if (novs.length > 0) g2.push(novs.shift());
        else if (exps.length > 0) g2.push(exps.shift());
      }
    }
    return [g1, g2];
  }

  buildWeekPlan(mondayDate, team, holidaysByYear) {
    const daysDiff = Math.round((mondayDate - this.epochMonday) / 86400000);
    const globalWeekIdx = Math.floor(daysDiff / 7);
    const isEvenWeek = (((globalWeekIdx % 2) + 2) % 2) === 0;
    const halfCycle = Math.floor(globalWeekIdx / 2);
    const invertWeekendSlots = (((halfCycle % 2) + 2) % 2) === 1;

    const weekDates = L2ScheduleRules.getWeekDates(mondayDate);
    const { pairA, pairB, ordered } = team;

    // 1. Duplas de referência da semana (Segunda e FDS — preservadas mesmo se Segunda for feriado/ausência)
    // Semana par: Seg Abertura = A, Seg Fechamento = B -> Sábado = B, Domingo = A
    // Semana ímpar: Seg Abertura = B, Seg Fechamento = A -> Sábado = A, Domingo = B
    // Domingos seguem SEMPRE A, B, A, B!
    const refOpeningPair = isEvenWeek ? pairA : pairB;
    const refClosingPair = isEvenWeek ? pairB : pairA;
    const satWorkPair = refClosingPair;
    const sunWorkPair = refOpeningPair;

    // 2. Titulares (Terça a Sexta) e Cobertura — ciclo fechado de 4 semanas:
    // Para cada pessoa: Abertura (0) -> Intermediário (1) -> Fechamento (2) -> Cobertura ('COV') -> Abertura (0)
    // Ao voltar de Cobertura, o último turno de titular era Fechamento (2), avançando para Abertura (0).
    const tueFriRoleByName = {};
    const baseWeekdayOffByName = {};
    const weekendOffByName = {};
    const empByName = {};

    ordered.forEach((emp, idx) => {
      const normName = L2ScheduleRules.normalizeName(emp.name);
      empByName[normName] = emp;
      if (ordered.length === 4) {
        const rolePos = (((idx + globalWeekIdx) % 4) + 4) % 4; // 0=Abertura, 1=Interm, 2=Fechamento, 3=Cobertura
        tueFriRoleByName[normName] = rolePos === 3 ? 'COV' : rolePos;
        // Folga de dia útil Terça(2) -> Quarta(3) -> Quinta(4) -> Sexta(5) -> Terça(2)
        baseWeekdayOffByName[normName] = 2 + ((((idx + globalWeekIdx) % 4) + 4) % 4);
      } else {
        tueFriRoleByName[normName] = idx % 3;
        baseWeekdayOffByName[normName] = 2 + ((((idx + globalWeekIdx) % 4) + 4) % 4);
      }
      const inPairA = pairA.some(p => L2ScheduleRules.normalizeName(p.name) === normName);
      // Quem trabalha Domingo (sunWorkPair) folga Sábado (6); quem trabalha Sábado (satWorkPair) folga Domingo (0)
      const worksSunday = isEvenWeek ? inPairA : !inPairA;
      weekendOffByName[normName] = worksSunday ? 6 : 0;
    });

    // Mapa final de folgas por colaborador nesta semana: { weekdayOffDow, weekendOffDow, transferredReason }
    const weekOffsByName = {};
    ordered.forEach(emp => {
      const normName = L2ScheduleRules.normalizeName(emp.name);
      weekOffsByName[normName] = {
        weekdayOffDow: baseWeekdayOffByName[normName],
        weekendOffDow: weekendOffByName[normName],
        movedByBirthday: false,
        movedByHoliday: false
      };
    });

    // Helper de férias na data
    const isOnVac = (emp, dateKey) => Boolean(this.store?.isEmployeeOnVacationOnDate && this.store.isEmployeeOnVacationOnDate(emp, dateKey));

    // 3. Regra de ANIVERSÁRIO na semana (Seg-Dom):
    // - Se já cair em uma das folgas da semana (weekdayOffDow ou weekendOffDow), mantém a escala.
    // - Se cair em dia de trabalho, transfere a folga de dia útil para o aniversário e preserva a outra folga.
    ordered.forEach(emp => {
      const normName = L2ScheduleRules.normalizeName(emp.name);
      const bDayMonth = L2ScheduleRules.parseBirthdayDayMonth(emp.birthday);
      if (!bDayMonth) return;

      const bDateEntry = weekDates.find(wd => wd.dayNumber === bDayMonth.day && wd.month === bDayMonth.month);
      if (!bDateEntry) return;
      if (isOnVac(emp, bDateEntry.dateKey)) return;

      const offs = weekOffsByName[normName];
      const bDow = bDateEntry.dayOfWeek;
      if (bDow === offs.weekdayOffDow || bDow === offs.weekendOffDow) {
        // Já cai em uma folga -> mantém a escala
        return;
      }
      // Cai em dia de trabalho -> transfere a folga de dia útil para o dia do aniversário, preservando a outra folga (FDS)
      offs.weekdayOffDow = bDow;
      offs.movedByBirthday = true;
    });

    // 4. Regra de FERIADO na Segunda-feira:
    // - Se já houver alguém de folga na segunda (ex.: aniversário na segunda), mantém.
    // - Se a segunda for feriado e ninguém estiver de folga na segunda, transfere para segunda a folga
    //   de dia útil de 1 pessoa (rodiziando pela semana). Essa pessoa trabalha no dia de origem apenas nesta semana.
    const monEntry = weekDates[0]; // Segunda-feira
    const monHolidays = holidaysByYear[monEntry.year] || L2ScheduleRules.getHolidaysForYear(monEntry.year);
    holidaysByYear[monEntry.year] = monHolidays;
    const isMondayHoliday = Boolean(monHolidays[monEntry.dateKey]);

    if (isMondayHoliday && ordered.length > 0) {
      const alreadyHasMondayOff = ordered.some(emp => {
        const norm = L2ScheduleRules.normalizeName(emp.name);
        const offs = weekOffsByName[norm];
        return offs.weekdayOffDow === 1 || offs.weekendOffDow === 1;
      });

      if (!alreadyHasMondayOff) {
        const startIdx = (((globalWeekIdx % ordered.length) + ordered.length) % ordered.length);
        let chosenEmp = null;
        for (let step = 0; step < ordered.length; step++) {
          const cand = ordered[(startIdx + step) % ordered.length];
          const cNorm = L2ScheduleRules.normalizeName(cand.name);
          const cOffs = weekOffsByName[cNorm];
          if (!isOnVac(cand, monEntry.dateKey) && !cOffs.movedByBirthday) {
            chosenEmp = cand;
            break;
          }
        }
        if (!chosenEmp) {
          chosenEmp = ordered.find(c => !isOnVac(c, monEntry.dateKey)) || ordered[startIdx];
        }
        if (chosenEmp) {
          const cNorm = L2ScheduleRules.normalizeName(chosenEmp.name);
          weekOffsByName[cNorm].weekdayOffDow = 1;
          weekOffsByName[cNorm].movedByHoliday = true;
        }
      }
    }

    return {
      globalWeekIdx,
      isEvenWeek,
      invertWeekendSlots,
      weekDates,
      refOpeningPair,
      refClosingPair,
      satWorkPair,
      sunWorkPair,
      tueFriRoleByName,
      weekOffsByName,
      ordered
    };
  }

  getExpectedTurnForDayOff(emp, dayOfWeek, weekPlan) {
    const norm = L2ScheduleRules.normalizeName(emp.name);
    if (dayOfWeek === 1) {
      const inOpen = weekPlan.refOpeningPair.some(p => L2ScheduleRules.normalizeName(p.name) === norm);
      return inOpen ? 0 : 2;
    }
    if (dayOfWeek >= 2 && dayOfWeek <= 5) {
      const role = weekPlan.tueFriRoleByName[norm];
      if (role === 0 || role === 1 || role === 2) return role;
      return 1; // Cobertura em folga: linha do meio (2º turno) para destaque limpo
    }
    // Sábado / Domingo: alterna slot 0 e slot 2 dentro da dupla que folga
    const offPair = (dayOfWeek === 6) ? weekPlan.sunWorkPair : weekPlan.satWorkPair;
    const idxInPair = offPair.findIndex(p => L2ScheduleRules.normalizeName(p.name) === norm);
    if (idxInPair === -1) return 0;
    const firstTurn = weekPlan.invertWeekendSlots ? 2 : 0;
    const secondTurn = weekPlan.invertWeekendSlots ? 0 : 2;
    return idxInPair === 0 ? firstTurn : secondTurn;
  }

  buildPlantonistaWorker(plantonista, dayOfWeek) {
    const dayStrMap = { 5: 'FRI', 6: 'SAT', 0: 'SUN' };
    const dayCode = dayStrMap[dayOfWeek];
    if (!dayCode) return null;

    const pDays = Array.isArray(plantonista.onCallDays)
      ? plantonista.onCallDays
      : (Array.isArray(plantonista.plantaoDays) ? plantonista.plantaoDays : []);
    if (!pDays.includes(dayCode)) return null;

    // Suporte a horário por dia (onCallByDay) ou horário geral do plantonista (onCallStart/onCallEnd)
    const perDayCfg = (plantonista.onCallByDay && plantonista.onCallByDay[dayCode]) || null;
    const shiftVal = String((perDayCfg && perDayCfg.shift) || plantonista.onCallShift || plantonista.plantaoShift || '2');
    const shiftIdx = (shiftVal === '3' ? 2 : (shiftVal === '1' ? 0 : 1));
    const startTime = (perDayCfg && perDayCfg.start) || plantonista.onCallStart || '';
    const endTime = (perDayCfg && perDayCfg.end) || plantonista.onCallEnd || '';
    const breakStart = (perDayCfg && perDayCfg.breakStart) || plantonista.onCallBreakStart || null;
    const breakEnd = (perDayCfg && perDayCfg.breakEnd) || plantonista.onCallBreakEnd || null;

    const isWeekend = (dayOfWeek === 0 || dayOfWeek === 6);
    const worker = {
      employeeName: (plantonista.name || '').trim().toUpperCase(),
      color: isWeekend ? 'RED' : 'NORMAL',
      isPlantonista: true,
      shiftType: 'PLANTAO'
    };

    if (startTime && endTime) {
      const sMin = L2ScheduleRules.parseTimeToMinutes(startTime);
      const eMin = L2ScheduleRules.parseTimeToMinutes(endTime);
      if (sMin !== null && eMin !== null && eMin > sMin) {
        worker.periods = [{ start: startTime, end: endTime }];
        worker.breakStart = breakStart;
        worker.breakEnd = breakEnd;
        worker.customTime = true;
        const net = L2ScheduleRules.computeWorkerNetMinutes(worker, shiftIdx);
        worker.isPartialPlantao = net < 480;
        worker.breakLabel = worker.isPartialPlantao ? 'Plantão parcial' : 'Plantão integral';
      }
    }

    return { shiftIdx, worker };
  }

  distributeWorkingEmployees(workingFixed, fullPlantonistas, dayOfWeek, weekPlan, team) {
    const slots = [[], [], []];
    const isWeekend = (dayOfWeek === 0 || dayOfWeek === 6);
    const workColor = isWeekend ? 'RED' : 'NORMAL';
    const totalFullWorking = workingFixed.length + fullPlantonistas.length;

    // Caso 1: Segunda-feira comum com 4 fixos trabalhando (0 plantonistas integrais)
    if (dayOfWeek === 1 && workingFixed.length === 4 && fullPlantonistas.length === 0) {
      weekPlan.refOpeningPair.forEach(e => slots[0].push({ employeeName: e.name, color: 'NORMAL' }));
      weekPlan.refClosingPair.forEach(e => slots[2].push({ employeeName: e.name, color: 'NORMAL' }));
      return slots;
    }

    // Caso 2: Terça a Sexta comum com 3 fixos trabalhando (0 plantonistas integrais)
    // Os titulares trabalham em seus próprios turnos; quem for cobertura cobre o turno de quem folgar!
    if (dayOfWeek >= 2 && dayOfWeek <= 5 && workingFixed.length === 3 && fullPlantonistas.length === 0 && team.isStandardFour) {
      let coverageEmp = null;
      const occupied = new Set();

      workingFixed.forEach(emp => {
        const norm = L2ScheduleRules.normalizeName(emp.name);
        const role = weekPlan.tueFriRoleByName[norm];
        if (role === 'COV') {
          coverageEmp = emp;
        } else if (role === 0 || role === 1 || role === 2) {
          slots[role].push({ employeeName: emp.name, color: 'NORMAL' });
          occupied.add(role);
        }
      });

      if (coverageEmp) {
        const missingTurn = [0, 1, 2].find(t => !occupied.has(t));
        const targetTurn = (missingTurn !== undefined) ? missingTurn : 1;
        slots[targetTurn].push({ employeeName: coverageEmp.name, color: 'NORMAL' });
      }
      return slots;
    }

    // Caso 3: Sábado ou Domingo com 2 fixos trabalhando (0 plantonistas integrais) -> 1 Abertura / 0 Interm / 1 Fechamento
    if (isWeekend && workingFixed.length === 2 && fullPlantonistas.length === 0) {
      const refPair = (dayOfWeek === 6) ? weekPlan.satWorkPair : weekPlan.sunWorkPair;
      const orderedPair = [...workingFixed].sort((a, b) => {
        const ia = refPair.findIndex(p => L2ScheduleRules.normalizeName(p.name) === L2ScheduleRules.normalizeName(a.name));
        const ib = refPair.findIndex(p => L2ScheduleRules.normalizeName(p.name) === L2ScheduleRules.normalizeName(b.name));
        return (ia === -1 ? 9 : ia) - (ib === -1 ? 9 : ib);
      });
      const openIdx = weekPlan.invertWeekendSlots ? 1 : 0;
      const closeIdx = weekPlan.invertWeekendSlots ? 0 : 1;
      slots[0].push({ employeeName: orderedPair[openIdx].name, color: 'RED' });
      slots[2].push({ employeeName: orderedPair[closeIdx].name, color: 'RED' });
      return slots;
    }

    // Caso Geral (2 -> 1/0/1, 3 -> 1/1/1, 4 -> 2/0/2, 5 -> 2/1/2, 6 -> 2/2/2)
    // Inclui segunda-feira feriado (3 trabalhando), aniversário (4 na terça ou 1-2 no sábado), férias (2 ou 3) e equipes com 5 ou 6!
    const [cap0, cap1, cap2] = L2ScheduleRules.getDistributionCounts(totalFullWorking);
    const caps = [cap0, cap1, cap2];
    const remainingFixed = [...workingFixed];

    // 1. Primeiro posiciona plantonistas integrais nos seus turnos solicitados (se houver vaga na distribuição)
    const extraPlantonistas = [];
    fullPlantonistas.forEach(fp => {
      if (slots[fp.shiftIdx].length < caps[fp.shiftIdx]) {
        slots[fp.shiftIdx].push(fp.worker);
      } else {
        extraPlantonistas.push(fp.worker);
      }
    });

    // 2. Se for dia de 4 pessoas (2/0/2) com 4 fixos -> forma duplas balanceadas (Novato + Experiente)
    if (totalFullWorking === 4 && remainingFixed.length === 4 && cap1 === 0) {
      const [g1, g2] = this.formBalancedPairs(remainingFixed, team.pairA, team.pairB);
      const openGroup = weekPlan.isEvenWeek ? g1 : g2;
      const closeGroup = weekPlan.isEvenWeek ? g2 : g1;
      openGroup.forEach(e => slots[0].push({ employeeName: e.name, color: workColor }));
      closeGroup.forEach(e => slots[2].push({ employeeName: e.name, color: workColor }));
      return slots;
    }

    // 3. Em dias úteis (Ter-Sex), respeita os titulares nos seus próprios turnos sempre que houver vaga na capacidade
    const unplaced = [];
    if (dayOfWeek >= 2 && dayOfWeek <= 5) {
      remainingFixed.forEach(emp => {
        const norm = L2ScheduleRules.normalizeName(emp.name);
        const role = weekPlan.tueFriRoleByName[norm];
        if ((role === 0 || role === 1 || role === 2) && slots[role].length < caps[role]) {
          slots[role].push({ employeeName: emp.name, color: workColor });
        } else {
          unplaced.push(emp);
        }
      });
    } else {
      remainingFixed.forEach(e => unplaced.push(e));
    }

    // 4. Aloca os demais combinando novato+experiente onde houver 2 vagas no mesmo turno
    const allRemainingWorkers = [
      ...unplaced.map(e => ({ employeeName: e.name, color: workColor, _emp: e })),
      ...extraPlantonistas
    ];

    // Preenche turnos com prioridade Abertura (0) -> Fechamento (2) -> Intermediário (1)
    const fillOrder = [0, 2, 1];
    while (allRemainingWorkers.length > 0) {
      let placed = false;
      for (const t of fillOrder) {
        if (slots[t].length < caps[t] && allRemainingWorkers.length > 0) {
          // Se já tem 1 pessoa no turno, tenta parear novato com experiente
          let pickIdx = 0;
          if (slots[t].length === 1 && allRemainingWorkers.length > 1) {
            const firstIsNovice = L2ScheduleRules.isNoviceEmployee({ name: slots[t][0].employeeName });
            const complementaryIdx = allRemainingWorkers.findIndex(item => {
              const candIsNovice = L2ScheduleRules.isNoviceEmployee(item._emp || { name: item.employeeName });
              return candIsNovice !== firstIsNovice;
            });
            if (complementaryIdx !== -1) pickIdx = complementaryIdx;
          }
          const picked = allRemainingWorkers.splice(pickIdx, 1)[0];
          delete picked._emp;
          slots[t].push(picked);
          placed = true;
        }
      }
      if (!placed) {
        const leftover = allRemainingWorkers.shift();
        delete leftover._emp;
        slots[1].push(leftover);
      }
    }

    return slots;
  }

  generateFiveByTwoSchedule(year, month) {
    const yearMonthKey = `${year}-${String(month).padStart(2, '0')}`;
    const rawActiveEmployees = this.store.getMonthEmployees(yearMonthKey);
    const selectedEmployeeIds = this.store.getMonthSelectedEmployeeIds(yearMonthKey);
    if (rawActiveEmployees.length === 0) {
      throw new Error('Nenhum funcionário ativo selecionado para a escala deste mês.');
    }

    // 1. Deduplica colaboradores ativos selecionados
    const uniqueEmployeesMap = new Map();
    rawActiveEmployees.forEach(emp => {
      const cleanName = L2ScheduleRules.normalizeName(emp.name);
      if (cleanName && !uniqueEmployeesMap.has(cleanName)) {
        uniqueEmployeesMap.set(cleanName, { ...emp, name: (emp.name || '').trim().toUpperCase() });
      }
    });

    const activeEmployees = Array.from(uniqueEmployeesMap.values());
    const regularEmps = activeEmployees.filter(e => !L2ScheduleRules.isPlantonista(e));
    const plantonistas = activeEmployees.filter(e => L2ScheduleRules.isPlantonista(e));
    const empsList = regularEmps.length > 0 ? regularEmps : activeEmployees;

    const team = this.resolveTeamStructure(empsList);
    const daysInMonth = new Date(year, month, 0).getDate();
    const daysSchedule = {};
    const holidaysByYear = {
      [year - 1]: L2ScheduleRules.getHolidaysForYear(year - 1),
      [year]: L2ScheduleRules.getHolidaysForYear(year),
      [year + 1]: L2ScheduleRules.getHolidaysForYear(year + 1)
    };
    const weekPlanCache = {};

    for (let day = 1; day <= daysInMonth; day++) {
      const dateObj = new Date(year, month - 1, day);
      const dayOfWeek = dateObj.getDay();
      const dayKey = L2ScheduleRules.formatIsoDate(dateObj);
      const mondayDate = L2ScheduleRules.getMondayOfWeek(dateObj);
      const mondayKey = L2ScheduleRules.formatIsoDate(mondayDate);

      if (!weekPlanCache[mondayKey]) {
        weekPlanCache[mondayKey] = this.buildWeekPlan(mondayDate, team, holidaysByYear);
      }
      const weekPlan = weekPlanCache[mondayKey];

      // Classifica os fixos do dia: Férias, Folga ou Trabalho
      const vacationList = [];
      const dayOffList = [];
      const workingFixed = [];

      team.ordered.forEach(emp => {
        const norm = L2ScheduleRules.normalizeName(emp.name);
        const onVac = Boolean(this.store?.isEmployeeOnVacationOnDate && this.store.isEmployeeOnVacationOnDate(emp, dayKey));
        if (onVac) {
          vacationList.push(emp);
          return;
        }
        const offs = weekPlan.weekOffsByName[norm];
        const isOffToday = Boolean(offs && (dayOfWeek === offs.weekdayOffDow || dayOfWeek === offs.weekendOffDow));
        if (isOffToday) {
          dayOffList.push(emp);
        } else {
          workingFixed.push(emp);
        }
      });

      // Avalia plantonistas efetivamente lançados para este dia (ex.: Carlos com dia/período explícito)
      const fullPlantonistas = [];
      const partialPlantonistas = [];
      plantonistas.forEach(p => {
        const onVac = Boolean(this.store?.isEmployeeOnVacationOnDate && this.store.isEmployeeOnVacationOnDate(p, dayKey));
        if (onVac) {
          vacationList.push(p);
          return;
        }
        const built = this.buildPlantonistaWorker(p, dayOfWeek);
        if (!built) return;
        if (built.worker.isPartialPlantao) partialPlantonistas.push(built);
        else fullPlantonistas.push(built);
      });

      // Distribui trabalhadores efetivos seguindo a matriz da Seção 2 e o rodízio da Seção 4
      const slots = this.distributeWorkingEmployees(workingFixed, fullPlantonistas, dayOfWeek, weekPlan, team);

      // Adiciona plantões parciais exatamente no turno/período lançado (cobre apenas aquele período)
      partialPlantonistas.forEach(pp => {
        slots[pp.shiftIdx].push(pp.worker);
      });

      // Aplica preferências explícitas (quando alguém tiver preferência fixa cadastrada)
      this.enforceShiftPreferences(slots, dayOfWeek, team.ordered);

      // Adiciona nomes em FOLGA (verde riscado) no turno previsto (inclusive sábado/domingo), sem contar como trabalho
      dayOffList.forEach(emp => {
        const expectedTurn = this.getExpectedTurnForDayOff(emp, dayOfWeek, weekPlan);
        slots[expectedTurn].push({
          employeeName: emp.name,
          color: 'GREEN',
          isDayOff: true
        });
      });

      // Adiciona nomes em FÉRIAS (vermelho riscado) na linha do meio (2º turno / Slot 1), sem contar como trabalho
      vacationList.forEach(ve => {
        const vNorm = L2ScheduleRules.normalizeName(ve.name);
        slots[0] = slots[0].filter(w => L2ScheduleRules.normalizeName(w.employeeName) !== vNorm);
        slots[1] = slots[1].filter(w => L2ScheduleRules.normalizeName(w.employeeName) !== vNorm);
        slots[2] = slots[2].filter(w => L2ScheduleRules.normalizeName(w.employeeName) !== vNorm);
        slots[1].push({
          employeeName: ve.name,
          color: 'RED',
          isVacation: true
        });
      });

      // Calcula e grava os turnos e intervalos oficiais (Seção 3)
      L2ScheduleRules.recalculateDayIntervals(slots);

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
      if (!emp || !emp.prefShift || emp.prefShift === 'NONE' || L2ScheduleRules.isPlantonista(emp)) return;
      const empNorm = L2ScheduleRules.normalizeName(emp.name);

      let currentSlotIdx = -1;
      let workerObj = null;
      for (let s = 0; s < 3; s++) {
        const foundIdx = slots[s].findIndex(w => L2ScheduleRules.normalizeName(w.employeeName) === empNorm && L2ScheduleRules.isWorkerWorking(w));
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
        const idxInCurrent = slots[currentSlotIdx].findIndex(w => L2ScheduleRules.normalizeName(w.employeeName) === empNorm && L2ScheduleRules.isWorkerWorking(w));
        if (idxInCurrent !== -1) slots[currentSlotIdx].splice(idxInCurrent, 1);

        let swapped = false;
        for (let i = 0; i < slots[targetSlotIdx].length; i++) {
          const targetWorker = slots[targetSlotIdx][i];
          if (!L2ScheduleRules.isWorkerWorking(targetWorker)) continue;
          const targetEmp = empsList.find(e => L2ScheduleRules.normalizeName(e.name) === L2ScheduleRules.normalizeName(targetWorker.employeeName));
          if (!targetEmp || targetEmp.prefShift === 'NONE') {
            const [movedTarget] = slots[targetSlotIdx].splice(i, 1);
            slots[currentSlotIdx].push(movedTarget);
            slots[targetSlotIdx].push(workerObj);
            swapped = true;
            break;
          }
        }
        if (!swapped) slots[targetSlotIdx].push(workerObj);
      }
    });
  }
}

/**
 * L2ScheduleValidator - Motor de Avisos Informativos (A: Domingos Consecutivos, B: <2 Folgas, C: >40h)
 * Recalcula em tempo real durante a edição manual, antes de salvar, e após arrastar/soltar ou colar.
 */
class L2ScheduleValidator {
  constructor(store) {
    this.store = store;
  }

  getDayFromSchedulesMap(allSchedules, dateKey) {
    if (!allSchedules || !dateKey) return null;
    const ym = dateKey.slice(0, 7);
    return allSchedules[ym]?.days?.[dateKey] || null;
  }

  getDayWorkersNormalized(dayData) {
    const out = [[], [], []];
    if (!dayData || !Array.isArray(dayData.slots)) return out;
    for (let i = 0; i < 3; i++) {
      const s = dayData.slots[i];
      if (!s) continue;
      const arr = Array.isArray(s) ? s : (Array.isArray(s.workers) ? s.workers : []);
      out[i] = arr.filter(w => w && w.employeeName && String(w.employeeName).trim());
    }
    return out;
  }

  hasScheduleDataForMonth(allSchedules, yearMonthKey) {
    const sched = allSchedules?.[yearMonthKey];
    if (!sched || !sched.days) return false;
    return Object.values(sched.days).some(d => {
      const slots = this.getDayWorkersNormalized(d);
      return slots.some(list => list.length > 0);
    });
  }

  getEmployeeDaySummary(emp, dateKey, allSchedules) {
    const empNorm = L2ScheduleRules.normalizeName(emp.name);
    const dayData = this.getDayFromSchedulesMap(allSchedules, dateKey);
    const slots = this.getDayWorkersNormalized(dayData);

    let isWorking = false;
    let isExplicitDayOff = false;
    let isVacation = Boolean(this.store?.isEmployeeOnVacationOnDate && this.store.isEmployeeOnVacationOnDate(emp, dateKey));
    let netMinutes = 0;

    for (let t = 0; t < 3; t++) {
      for (const w of slots[t]) {
        if (L2ScheduleRules.normalizeName(w.employeeName) !== empNorm) continue;
        if (L2ScheduleRules.isWorkerVacation(w)) {
          isVacation = true;
        } else if (L2ScheduleRules.isWorkerDayOff(w)) {
          isExplicitDayOff = true;
        } else if (L2ScheduleRules.isWorkerWorking(w)) {
          isWorking = true;
          netMinutes += L2ScheduleRules.computeWorkerNetMinutes(w, t);
        }
      }
    }

    return {
      hasDayRecord: Boolean(dayData),
      isWorking,
      isExplicitDayOff,
      isVacation,
      netMinutes
    };
  }

  /**
   * Avalia todos os avisos (A, B, C) para um conjunto de datas ou para um mês inteiro.
   * @param {Object} options
   *   - allSchedules: mapa { 'YYYY-MM': scheduleObj } (pode conter rascunho não salvo)
   *   - targetYearMonth: 'YYYY-MM' (usado quando targetDateKeys não é passado)
   *   - targetDateKeys: Array<'YYYY-MM-DD'> (usado em edições/trocas pontuais para checar semanas/domingos afetados)
   *   - employees: lista opcional de colaboradores
   */
  evaluate({ allSchedules, targetYearMonth = null, targetDateKeys = null, employees = null }) {
    const warnings = [];
    const schedulesMap = allSchedules || (this.store?.getAllSchedules ? this.store.getAllSchedules() : {});
    const allEmps = Array.isArray(employees) ? employees : (this.store?.getEmployees ? this.store.getEmployees() : []);
    // Apenas colaboradores fixos ativos entram nos avisos A, B e C (Carlos continua no regime de plantões)
    const fixedEmps = allEmps.filter(e => e && e.status !== 'INACTIVE' && !L2ScheduleRules.isPlantonista(e));
    if (fixedEmps.length === 0) return warnings;

    // Determina as datas-alvo a inspecionar
    let inspectDateKeys = [];
    if (Array.isArray(targetDateKeys) && targetDateKeys.length > 0) {
      inspectDateKeys = [...new Set(targetDateKeys.filter(Boolean))].sort();
    } else if (targetYearMonth) {
      if (!this.hasScheduleDataForMonth(schedulesMap, targetYearMonth)) return warnings;
      const [y, m] = targetYearMonth.split('-').map(Number);
      const totalDays = new Date(y, m, 0).getDate();
      for (let d = 1; d <= totalDays; d++) {
        inspectDateKeys.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
      }
    } else {
      return warnings;
    }

    // Coleta todas as semanas distintas (Segunda a Domingo) tocadas pelas datas-alvo
    const weeksMap = new Map();
    inspectDateKeys.forEach(dk => {
      const dt = L2ScheduleRules.parseIsoDate(dk);
      const mon = L2ScheduleRules.getMondayOfWeek(dt);
      const monKey = L2ScheduleRules.formatIsoDate(mon);
      if (!weeksMap.has(monKey)) {
        weeksMap.set(monKey, { mondayDate: mon, weekDates: L2ScheduleRules.getWeekDates(mon) });
      }
    });

    const sortedWeekKeys = Array.from(weeksMap.keys()).sort();

    // =========================================================================
    // AVISO A — DOMINGOS CONSECUTIVOS (confere domingo anterior e seguinte,
    // mesmo que pertençam a outro mês!)
    // =========================================================================
    const relevantSundayKeys = new Set();
    sortedWeekKeys.forEach(monKey => {
      const sunKey = weeksMap.get(monKey).weekDates[6].dateKey;
      relevantSundayKeys.add(sunKey);
    });

    const emittedSundayRuns = new Set();
    fixedEmps.forEach(emp => {
      const empNorm = L2ScheduleRules.normalizeName(emp.name);
      const empLabel = emp.name;

      relevantSundayKeys.forEach(sunKey => {
        const sunSummary = this.getEmployeeDaySummary(emp, sunKey, schedulesMap);
        if (!sunSummary.isWorking) return;

        // Expande para trás (domingos anteriores trabalhados, mesmo em mês anterior)
        let startSun = L2ScheduleRules.parseIsoDate(sunKey);
        while (true) {
          const prevSun = new Date(startSun.getFullYear(), startSun.getMonth(), startSun.getDate() - 7);
          const prevKey = L2ScheduleRules.formatIsoDate(prevSun);
          if (this.getEmployeeDaySummary(emp, prevKey, schedulesMap).isWorking) {
            startSun = prevSun;
          } else {
            break;
          }
        }

        // Expande para frente (domingos seguintes trabalhados, mesmo em mês seguinte)
        const runDates = [];
        let cursor = new Date(startSun.getFullYear(), startSun.getMonth(), startSun.getDate());
        while (true) {
          const curKey = L2ScheduleRules.formatIsoDate(cursor);
          if (this.getEmployeeDaySummary(emp, curKey, schedulesMap).isWorking) {
            runDates.push(curKey);
            cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 7);
          } else {
            break;
          }
        }

        if (runDates.length >= 2) {
          const runId = `${empNorm}::${runDates.join(',')}`;
          if (emittedSundayRuns.has(runId)) return;
          emittedSundayRuns.add(runId);

          const formattedDates = runDates.map(dk => L2ScheduleRules.formatDateBrShort(dk));
          const datesPhrase = formattedDates.length === 2
            ? `${formattedDates[0]} e ${formattedDates[1]}`
            : `${formattedDates.slice(0, -1).join(', ')} e ${formattedDates[formattedDates.length - 1]}`;

          const countWords = { 2: 'dois', 3: 'três', 4: 'quatro', 5: 'cinco' };
          const countLabel = countWords[runDates.length] || String(runDates.length);

          let message = `${empLabel} está escalado(a) nos domingos ${datesPhrase}. Serão ${countLabel} domingos seguidos.`;
          let exceedsIndividualLimit = false;

          if (emp.gender === 'F') {
            // Feminino: referência 1 domingo trabalhado e 1 folga
            exceedsIndividualLimit = true;
            message += ' Também excede o limite individual (Feminino: referência de trabalhar 1 domingo e folgar no seguinte).';
          } else if (emp.gender === 'M') {
            // Masculino: ao menos 1 domingo de folga em qualquer sequência de 3 domingos
            if (runDates.length >= 3) {
              exceedsIndividualLimit = true;
              message += ' Também excede o limite individual (Masculino: deve haver ao menos 1 domingo de folga em qualquer sequência de 3 domingos).';
            }
          } else {
            // Sexo pendente em cadastro antigo: mantém domingos alternados como referência
            exceedsIndividualLimit = true;
            message += ' Cadastro de sexo pendente: mantendo a referência de domingos alternados (1 trabalhado e 1 de folga).';
          }

          warnings.push({
            code: 'CONSECUTIVE_SUNDAYS',
            severity: exceedsIndividualLimit ? 'error' : 'warning',
            employeeName: empLabel,
            dates: runDates,
            consecutiveCount: runDates.length,
            exceedsIndividualLimit,
            message
          });
        }
      });
    });

    // =========================================================================
    // AVISO B — MENOS DE DUAS FOLGAS NA SEMANA (Segunda a Domingo)
    // AVISO C — MAIS DE 40 HORAS NA SEMANA (em minutos exatos; 40h01 já avisa)
    // =========================================================================
    sortedWeekKeys.forEach(monKey => {
      const { weekDates } = weeksMap.get(monKey);
      const monBr = L2ScheduleRules.formatDateBrShort(weekDates[0].dateKey);
      const sunBr = L2ScheduleRules.formatDateBrShort(weekDates[6].dateKey);

      fixedEmps.forEach(emp => {
        let workedDaysCount = 0;
        let nonWorkingDatesCount = 0;
        let vacationDaysCount = 0;
        let weekNetMinutes = 0;

        weekDates.forEach(wd => {
          const sum = this.getEmployeeDaySummary(emp, wd.dateKey, schedulesMap);
          if (sum.isWorking) {
            workedDaysCount++;
            weekNetMinutes += sum.netMinutes;
          } else {
            nonWorkingDatesCount++;
            if (sum.isVacation) vacationDaysCount++;
          }
        });

        // Se a pessoa não trabalhou nenhum dia nesta semana, não dispara aviso B ou C
        if (workedDaysCount === 0) return;

        // AVISO B: Menos de 2 folgas (datas distintas sem trabalho; afastamentos por férias contam como não-trabalho para evitar aviso indevido)
        if (nonWorkingDatesCount < 2) {
          const folgasTxt = nonWorkingDatesCount === 0
            ? 'nenhuma das 2 folgas (0 de 2)'
            : `apenas ${nonWorkingDatesCount} das 2 folgas`;
          warnings.push({
            code: 'LOW_DAYS_OFF',
            severity: nonWorkingDatesCount === 0 ? 'error' : 'warning',
            employeeName: emp.name,
            weekStart: weekDates[0].dateKey,
            weekEnd: weekDates[6].dateKey,
            daysOffCount: nonWorkingDatesCount,
            vacationDaysCount,
            message: `${emp.name} tem ${folgasTxt} na semana de ${monBr} a ${sunBr}.`
          });
        }

        // AVISO C: Mais de 40h na semana (2400 min = 40h00 OK; 2401 min = 40h01 avisa!)
        if (weekNetMinutes > L2ScheduleRules.WEEKLY_LIMIT_MINUTES) {
          const excessMinutes = weekNetMinutes - L2ScheduleRules.WEEKLY_LIMIT_MINUTES;
          const totalLabel = L2ScheduleRules.formatMinutesToLabel(weekNetMinutes);
          const excessLabel = L2ScheduleRules.formatMinutesToLabel(excessMinutes);
          warnings.push({
            code: 'WEEKLY_OVERTIME',
            severity: 'error',
            employeeName: emp.name,
            weekStart: weekDates[0].dateKey,
            weekEnd: weekDates[6].dateKey,
            totalMinutes: weekNetMinutes,
            excessMinutes,
            message: `${emp.name} está escalado(a) para ${totalLabel} na semana de ${monBr} a ${sunBr}, ${excessLabel} acima das 40h.`
          });
        }
      });
    });

    return warnings;
  }
}

const scheduler = new PharmacyScheduler(window.store);
window.L2ScheduleRules = L2ScheduleRules;
window.scheduler = scheduler;
window.scheduleValidator = new L2ScheduleValidator(window.store);
