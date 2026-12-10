/**
 * SCHEDULER.JS - Motor Oficial da Loja 2 (L2): Regime Exclusivo 5x2 (a partir de 2026-12)
 * Inclui:
 * - L2ScheduleRules: horários, intervalos, distribuição por efetivo, reconciliação automática
 *   do plantonista por função (Sex-Dom com <3 fixos) e cálculo exato em minutos
 * - PharmacyScheduler: geração 5x2 com duplas novato+experiente, rodízio semanal contínuo,
 *   titulares + cobertura, preferências seguras (sem esvaziar abertura/fechamento),
 *   folgas Ter-Sex, feriados, aniversários e férias
 * - L2ScheduleValidator: avisos informativos A (Domingos Consecutivos), B (<2 Folgas explícitas /
 *   dia sem atribuição / semana incompleta), C (>40h) e Cobertura/Reforço
 */
const L2ScheduleRules = {
  STORE_ID: 'loja2',
  REGIME: '5x2',
  EFFECTIVE_FROM: '2026-12',
  WEEKLY_LIMIT_MINUTES: 42 * 60, // 2520 minutos (42h00 exatas ficam normais; 42h01 dispara aviso para fixos)
  WEEKDAY_NAMES: ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'],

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

  // Identifica qualquer colaborador cadastrado na função de Plantonista (independente do nome)
  isPlantonista(emp) {
    if (!emp) return false;
    if (emp.prefShift === 'PLANTONISTA') return true;
    const roleNorm = this.normalizeName(emp.role || '');
    return roleNorm.includes('PLANTONISTA');
  },

  isPlantonistaByName(employeeName, employeesList) {
    const norm = this.normalizeName(employeeName);
    if (!norm || !Array.isArray(employeesList)) return false;
    const found = employeesList.find(e => e && this.normalizeName(e.name) === norm);
    return Boolean(found && this.isPlantonista(found));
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

  buildAutoPlantonistaWorker(plantonista, dayOfWeek) {
    const isWeekend = (dayOfWeek === 0 || dayOfWeek === 6);
    const spec = this.getDefaultShiftSpec(1, 0, 1, false);
    return {
      employeeName: (plantonista.name || '').trim().toUpperCase(),
      color: isWeekend ? 'RED' : 'NORMAL',
      isPlantonista: true,
      autoPlantonista: true,
      shiftType: 'INTERMEDIARIO',
      periods: spec.periods.map(p => ({ start: p.start, end: p.end })),
      breakStart: spec.breakStart,
      breakEnd: spec.breakEnd,
      breakLabel: spec.breakLabel,
      coversDinnerBreak: true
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

  DEFAULT_OPERATING_HOURS: { start: '07:00', end: '22:00' },

  formatExcessMinutesLabel(excessMinutes) {
    const mins = Math.max(0, Math.round(Number(excessMinutes) || 0));
    if (mins < 60) return `${mins} min`;
    return this.formatMinutesToLabel(mins);
  },

  formatMinutesToHHMM(totalMinutes) {
    if (totalMinutes === null || totalMinutes === undefined || !Number.isFinite(totalMinutes)) return '';
    const clamped = Math.max(0, Math.min(24 * 60, Math.round(totalMinutes)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  },

  normalizeTimeHHMM(timeStr) {
    const mins = this.parseTimeToMinutes(timeStr);
    if (mins === null) return null;
    return this.formatMinutesToHHMM(mins);
  },

  getOperatingHoursForDay(dayData, dateKey) {
    const custom = dayData?.operatingHours || dayData?.storeHours || null;
    const startStr = this.normalizeTimeHHMM(custom?.start) || this.DEFAULT_OPERATING_HOURS.start;
    const endStr = this.normalizeTimeHHMM(custom?.end) || this.DEFAULT_OPERATING_HOURS.end;
    const startMin = this.parseTimeToMinutes(startStr);
    const endMin = this.parseTimeToMinutes(endStr);
    if (startMin !== null && endMin !== null && endMin > startMin) {
      return { start: startStr, end: endStr, startMin, endMin };
    }
    return {
      start: this.DEFAULT_OPERATING_HOURS.start,
      end: this.DEFAULT_OPERATING_HOURS.end,
      startMin: 7 * 60,
      endMin: 22 * 60
    };
  },

  getEffectiveWorkerSchedule(worker, turnIndex = 0) {
    if (!this.isWorkerWorking(worker)) {
      return { isWorking: false, periods: [], breakStart: null, breakEnd: null, isBroken: false };
    }
    let periods = [];
    let breakStart = worker.breakStart ? this.normalizeTimeHHMM(worker.breakStart) : null;
    let breakEnd = worker.breakEnd ? this.normalizeTimeHHMM(worker.breakEnd) : null;

    if (Array.isArray(worker.periods) && worker.periods.length > 0) {
      periods = worker.periods
        .map(p => ({ start: this.normalizeTimeHHMM(p?.start), end: this.normalizeTimeHHMM(p?.end) }))
        .filter(p => p.start && p.end);
    }

    if (periods.length === 0) {
      const def = this.getDefaultShiftSpec(turnIndex, 0, 1, false);
      periods = def.periods.map(p => ({ start: p.start, end: p.end }));
      breakStart = def.breakStart || null;
      breakEnd = def.breakEnd || null;
    }

    const isBroken = periods.length >= 2;
    if (isBroken) {
      const e1 = this.parseTimeToMinutes(periods[0].end);
      const s2 = this.parseTimeToMinutes(periods[1].start);
      if (e1 !== null && s2 !== null && s2 > e1) {
        breakStart = periods[0].end;
        breakEnd = periods[1].start;
      } else {
        breakStart = null;
        breakEnd = null;
      }
    }

    return { isWorking: true, periods, breakStart, breakEnd, isBroken };
  },

  getWorkerActiveSegments(worker, turnIndex = 0) {
    const eff = this.getEffectiveWorkerSchedule(worker, turnIndex);
    if (!eff.isWorking || eff.periods.length === 0) return [];

    const segments = [];
    if (eff.periods.length === 1) {
      const s = this.parseTimeToMinutes(eff.periods[0].start);
      const e = this.parseTimeToMinutes(eff.periods[0].end);
      if (s === null || e === null || e <= s) return [];

      const bs = eff.breakStart ? this.parseTimeToMinutes(eff.breakStart) : null;
      const be = eff.breakEnd ? this.parseTimeToMinutes(eff.breakEnd) : null;

      if (bs !== null && be !== null && be > bs) {
        const clampedBs = Math.max(s, Math.min(e, bs));
        const clampedBe = Math.max(s, Math.min(e, be));
        if (clampedBs > s) segments.push({ start: s, end: clampedBs });
        if (e > clampedBe) segments.push({ start: clampedBe, end: e });
      } else {
        segments.push({ start: s, end: e });
      }
    } else {
      eff.periods.forEach(p => {
        const s = this.parseTimeToMinutes(p.start);
        const e = this.parseTimeToMinutes(p.end);
        if (s !== null && e !== null && e > s) {
          segments.push({ start: s, end: e });
        }
      });
    }
    return segments;
  },

  /**
   * Valida horários livres por funcionário:
   * - Ordem cronológica obrigatória (entrada < saída, início < fim).
   * - No modo Contínuo: intervalo opcional, mas se preenchido deve ter início < retorno e ficar dentro do expediente.
   * - No modo 2 Períodos (turno quebrado): aceita períodos consecutivos (p1End === p2Start sem sobreposição nem lacuna)
   *   e bloqueia sobreposição ou inversão (p2Start < p1End).
   */
  validateWorkerTimes({ employeeName, isWorking, mode = 'CONTINUOUS', p1Start, p1End, p2Start, p2End, breakStart, breakEnd }) {
    const errors = [];
    if (!isWorking) return { valid: true, errors };

    const label = employeeName || 'Colaborador';
    const s1 = this.parseTimeToMinutes(p1Start);
    const e1 = this.parseTimeToMinutes(p1End);

    if (s1 === null || e1 === null) {
      errors.push(`Informe entrada e saída válidas para ${label}.`);
      return { valid: false, errors };
    }
    if (e1 <= s1) {
      errors.push(`Horário inválido para ${label}: a entrada (${p1Start}) deve ser anterior à saída (${p1End}).`);
      return { valid: false, errors };
    }

    if (mode === 'SPLIT') {
      const hasP2Start = Boolean(p2Start && String(p2Start).trim());
      const hasP2End = Boolean(p2End && String(p2End).trim());
      if (hasP2Start !== hasP2End) {
        errors.push(`Preencha início e fim do 2º período de ${label}, ou deixe ambos em branco.`);
        return { valid: false, errors };
      }
      if (hasP2Start && hasP2End) {
        const s2 = this.parseTimeToMinutes(p2Start);
        const e2 = this.parseTimeToMinutes(p2End);
        if (s2 === null || e2 === null) {
          errors.push(`Informe horários válidos no 2º período de ${label}.`);
          return { valid: false, errors };
        }
        if (e2 <= s2) {
          errors.push(`2º período inválido para ${label}: o início (${p2Start}) deve ser anterior ao fim (${p2End}).`);
          return { valid: false, errors };
        }
        // Períodos consecutivos (s2 === e1) são permitidos (sem sobreposição e sem lacuna).
        // Apenas s2 < e1 caracteriza sobreposição ou fora de ordem!
        if (s2 < e1) {
          errors.push(`Os períodos de ${label} não podem se sobrepor nem ficar fora de ordem (1º período termina às ${this.formatMinutesToHHMM(e1)} e 2º começa às ${this.formatMinutesToHHMM(s2)}).`);
          return { valid: false, errors };
        }
      }
    } else {
      const hasBs = Boolean(breakStart && String(breakStart).trim());
      const hasBe = Boolean(breakEnd && String(breakEnd).trim());
      if (hasBs !== hasBe) {
        errors.push(`Preencha início e retorno do intervalo de ${label}, ou deixe ambos em branco.`);
        return { valid: false, errors };
      }
      if (hasBs && hasBe) {
        const bs = this.parseTimeToMinutes(breakStart);
        const be = this.parseTimeToMinutes(breakEnd);
        if (bs === null || be === null) {
          errors.push(`Informe horários válidos para o intervalo de ${label}.`);
          return { valid: false, errors };
        }
        if (be <= bs) {
          errors.push(`Intervalo inválido para ${label}: o início (${breakStart}) deve ser anterior ao retorno (${breakEnd}).`);
          return { valid: false, errors };
        }
        if (bs <= s1 || be >= e1) {
          errors.push(`O intervalo de ${label} (${this.formatMinutesToHHMM(bs)}–${this.formatMinutesToHHMM(be)}) deve ficar dentro do expediente (${this.formatMinutesToHHMM(s1)}–${this.formatMinutesToHHMM(e1)}).`);
          return { valid: false, errors };
        }
      }
    }

    return { valid: errors.length === 0, errors };
  },

  /**
   * Analisa a cobertura efetiva da farmácia minuto a minuto no expediente da data (padrão 07:00 às 22:00).
   * - Junta períodos ativos de todos os funcionários trabalhando (fixos + plantonistas).
   * - Desconta intervalos, tempo entre períodos do turno quebrado, folgas e férias.
   * - Troca no mesmo minuto (13:00 -> 13:00) é contínua (0 lacuna).
   * - 13:00 -> 13:01 aponta lacuna exata "das 13:00 às 13:01".
   */
  analyzeDayCoverage(dayData, dateKey, isDayGenerated = true) {
    const operatingHours = this.getOperatingHoursForDay(dayData, dateKey);
    if (!isDayGenerated) {
      return {
        status: 'UNGENERATED',
        operatingHours,
        coveredSegments: [],
        gaps: [],
        message: null,
        shortMessage: null
      };
    }

    const openMin = operatingHours.startMin;
    const closeMin = operatingHours.endMin;
    const rawSegments = [];

    if (dayData && Array.isArray(dayData.slots)) {
      for (let t = 0; t < 3; t++) {
        const s = dayData.slots[t];
        const workers = Array.isArray(s) ? s : (Array.isArray(s?.workers) ? s.workers : []);
        workers.forEach(w => {
          if (!w || !w.employeeName || !this.isWorkerWorking(w)) return;
          const segs = this.getWorkerActiveSegments(w, t);
          segs.forEach(seg => {
            const cs = Math.max(openMin, seg.start);
            const ce = Math.min(closeMin, seg.end);
            if (ce > cs) rawSegments.push({ start: cs, end: ce });
          });
        });
      }
    }

    rawSegments.sort((a, b) => (a.start - b.start) || (a.end - b.end));
    const merged = [];
    for (const seg of rawSegments) {
      if (merged.length === 0) {
        merged.push({ start: seg.start, end: seg.end });
      } else {
        const last = merged[merged.length - 1];
        if (seg.start <= last.end) {
          last.end = Math.max(last.end, seg.end);
        } else {
          merged.push({ start: seg.start, end: seg.end });
        }
      }
    }

    const gaps = [];
    let cursor = openMin;
    for (const seg of merged) {
      if (seg.start > cursor) {
        gaps.push({
          start: cursor,
          end: seg.start,
          startStr: this.formatMinutesToHHMM(cursor),
          endStr: this.formatMinutesToHHMM(seg.start)
        });
      }
      cursor = Math.max(cursor, seg.end);
    }
    if (cursor < closeMin) {
      gaps.push({
        start: cursor,
        end: closeMin,
        startStr: this.formatMinutesToHHMM(cursor),
        endStr: this.formatMinutesToHHMM(closeMin)
      });
    }

    if (gaps.length === 0) {
      return {
        status: 'COVERED',
        operatingHours,
        coveredSegments: merged,
        gaps: [],
        message: null,
        shortMessage: null
      };
    }

    const dt = this.parseIsoDate(dateKey);
    const shortWeekdayNames = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
    const dayName = shortWeekdayNames[dt.getDay()];
    const brDate = this.formatDateBrShort(dateKey);
    const gapPhrases = gaps.map(g => `das ${g.startStr} às ${g.endStr}`);
    const joined = gapPhrases.length === 1
      ? gapPhrases[0]
      : `${gapPhrases.slice(0, -1).join(', ')} e ${gapPhrases[gapPhrases.length - 1]}`;

    return {
      status: 'GAPS',
      operatingHours,
      coveredSegments: merged,
      gaps,
      message: `${dayName}, ${brDate}: farmácia sem cobertura ${joined}.`,
      shortMessage: `Sem cobertura ${joined}`
    };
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
          if (Array.isArray(w.periods) && w.periods.length > 0) {
            if (w.periods.length === 2) {
              const e1Min = this.parseTimeToMinutes(w.periods[0].end);
              const s2Min = this.parseTimeToMinutes(w.periods[1].start);
              if (e1Min !== null && s2Min !== null && s2Min > e1Min) {
                w.breakStart = w.periods[0].end;
                w.breakEnd = w.periods[1].start;
                w.breakLabel = `Intervalo ${this.formatShortTime(w.breakStart)}–${this.formatShortTime(w.breakEnd)}`;
              } else {
                w.breakStart = null;
                w.breakEnd = null;
                w.breakLabel = 'Sem intervalo';
              }
            } else if (w.breakStart && w.breakEnd) {
              w.breakLabel = `Intervalo ${this.formatShortTime(w.breakStart)}–${this.formatShortTime(w.breakEnd)}`;
            } else {
              w.breakLabel = w.isPartialPlantao ? 'Plantão parcial' : 'Sem intervalo';
            }
          }
          return;
        }

        const spec = this.getDefaultShiftSpec(t, workPos, totalWorking, hasIntermediario);
        w.shiftType = spec.shiftType;
        w.periods = spec.periods.map(p => ({ start: p.start, end: p.end }));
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

  TURN_NAMES: ['Abertura', 'Intermediário', 'Fechamento'],

  describeOccurrenceInDay(worker, turnIndex) {
    if (this.isWorkerVacation(worker)) return 'consta como férias';
    if (this.isWorkerDayOff(worker)) return 'consta como folga';
    const turnName = this.TURN_NAMES[turnIndex] || `${turnIndex + 1}º Turno`;
    return `está escalado(a) no turno de ${turnName}`;
  },

  findEmployeeInSlots(slots, employeeName) {
    const targetNorm = this.normalizeName(employeeName);
    if (!targetNorm || !Array.isArray(slots)) return null;
    for (let t = 0; t < 3; t++) {
      const list = Array.isArray(slots[t]) ? slots[t] : (Array.isArray(slots[t]?.workers) ? slots[t].workers : []);
      const found = list.find(w => w && this.normalizeName(w.employeeName) === targetNorm);
      if (found) return { worker: found, turnIndex: t };
    }
    return null;
  },

  formatDuplicateConflictMessage(employeeName, dateKey, existingWorker, existingTurnIndex) {
    const brDate = this.formatDateBrShort(dateKey);
    const desc = this.describeOccurrenceInDay(existingWorker, existingTurnIndex);
    return `${employeeName} já ${desc} em ${brDate}. Edite o registro desse dia para alterar a escala.`;
  },

  /**
   * Simula e valida um arrastar/soltar (ou troca) em cópias isoladas de origem e destino.
   * Regras:
   * - Cada funcionário só pode aparecer 1 vez por data (considerando Abertura, Intermediário, Fechamento, folga e férias).
   * - Mover a única ocorrência entre turnos do mesmo dia é permitido.
   * - Se origem ou destino ficar com duplicidade, cancela toda a operação sem alterar nenhum dos dois dias.
   */
  simulateDragOrSwap({
    sourceSlots,
    targetSlots,
    sourceDateKey,
    targetDateKey,
    sourceTurnIndex,
    sourceWorkerIndex,
    targetTurnIndex,
    isGrouping,
    replaceWorkerIndex,
    employees,
    store
  }) {
    const sameDay = (sourceDateKey === targetDateKey);
    const draftSource = this.cloneSlotsArray(sourceSlots);
    const draftTarget = sameDay ? draftSource : this.cloneSlotsArray(targetSlots);

    const srcList = draftSource[sourceTurnIndex] || [];
    if (sourceWorkerIndex < 0 || sourceWorkerIndex >= srcList.length) {
      return { ok: false, reason: 'Atribuição de origem não encontrada.' };
    }

    const [movedWorker] = srcList.splice(sourceWorkerIndex, 1);
    const dstList = draftTarget[targetTurnIndex] || [];

    const isSwap = !isGrouping && dstList.length > 0;
    let targetWorker = null;

    if (isSwap) {
      const idxToReplace = (replaceWorkerIndex >= 0 && replaceWorkerIndex < dstList.length) ? replaceWorkerIndex : 0;
      targetWorker = dstList[idxToReplace];
      // Se soltar em cima da própria pessoa no mesmo dia/turno, nada muda
      if (targetWorker && this.normalizeName(targetWorker.employeeName) === this.normalizeName(movedWorker.employeeName)) {
        return { ok: false, reason: null, noop: true };
      }

      // Remove temporariamente o alvo para checar se o movido já existe em OUTRO lugar do destino
      dstList.splice(idxToReplace, 1);

      // 1) Verifica duplicidade no DESTINO (para movedWorker)
      const dupInTarget = this.findEmployeeInSlots(draftTarget, movedWorker.employeeName);
      if (dupInTarget) {
        return {
          ok: false,
          conflictDateKey: targetDateKey,
          conflictEmployee: movedWorker.employeeName,
          reason: this.formatDuplicateConflictMessage(movedWorker.employeeName, targetDateKey, dupInTarget.worker, dupInTarget.turnIndex)
        };
      }

      // 2) Verifica duplicidade na ORIGEM (para targetWorker, quando trocar entre dias diferentes)
      if (!sameDay && targetWorker) {
        const dupInSource = this.findEmployeeInSlots(draftSource, targetWorker.employeeName);
        if (dupInSource) {
          return {
            ok: false,
            conflictDateKey: sourceDateKey,
            conflictEmployee: targetWorker.employeeName,
            reason: this.formatDuplicateConflictMessage(targetWorker.employeeName, sourceDateKey, dupInSource.worker, dupInSource.turnIndex)
          };
        }
      }

      // Insere cada um na posição trocada
      dstList.splice(idxToReplace, 0, movedWorker);
      if (targetWorker) {
        srcList.splice(sourceWorkerIndex, 0, targetWorker);
      }
    } else {
      // Arraste para área livre / turno vazio: verifica se movedWorker já consta em qualquer turno do destino
      const dupInTarget = this.findEmployeeInSlots(draftTarget, movedWorker.employeeName);
      if (dupInTarget) {
        return {
          ok: false,
          conflictDateKey: targetDateKey,
          conflictEmployee: movedWorker.employeeName,
          reason: this.formatDuplicateConflictMessage(movedWorker.employeeName, targetDateKey, dupInTarget.worker, dupInTarget.turnIndex)
        };
      }
      dstList.push(movedWorker);
    }

    // Verificação extra de férias cadastradas na data destino/origem (caso ainda não estivesse no slot)
    if (store?.isEmployeeOnVacationOnDate && Array.isArray(employees)) {
      const checkVacConflict = (worker, dateKey) => {
        if (!worker || this.isWorkerVacation(worker)) return null;
        const emp = employees.find(e => e && this.normalizeName(e.name) === this.normalizeName(worker.employeeName));
        if (emp && store.isEmployeeOnVacationOnDate(emp, dateKey)) {
          const brDate = this.formatDateBrShort(dateKey);
          return `${worker.employeeName} já consta como férias em ${brDate}. Edite o registro desse dia para alterar a escala.`;
        }
        return null;
      };
      if (!sameDay) {
        const vacTargetErr = checkVacConflict(movedWorker, targetDateKey);
        if (vacTargetErr) return { ok: false, conflictDateKey: targetDateKey, conflictEmployee: movedWorker.employeeName, reason: vacTargetErr };
        if (targetWorker) {
          const vacSourceErr = checkVacConflict(targetWorker, sourceDateKey);
          if (vacSourceErr) return { ok: false, conflictDateKey: sourceDateKey, conflictEmployee: targetWorker.employeeName, reason: vacSourceErr };
        }
      }
    }

    return {
      ok: true,
      sameDay,
      isSwap,
      movedWorker,
      targetWorker,
      draftSource,
      draftTarget
    };
  },

  cloneSlotsArray(rawSlots) {
    const out = [[], [], []];
    if (!Array.isArray(rawSlots)) return out;
    for (let i = 0; i < 3; i++) {
      const s = rawSlots[i];
      if (!s) continue;
      const arr = Array.isArray(s) ? s : (Array.isArray(s.workers) ? s.workers : []);
      const seen = new Set();
      arr.forEach(item => {
        if (!item || !item.employeeName || !String(item.employeeName).trim()) return;
        const norm = this.normalizeName(item.employeeName);
        if (seen.has(norm)) return;
        seen.add(norm);
        out[i].push(JSON.parse(JSON.stringify(item)));
      });
    }
    return out;
  },

  /**
   * Reconciliação unificada (usada na geração, na prévia do modal, no salvamento e no arrastar/soltar):
   * - Em Sexta, Sábado e Domingo:
   *   - Conta quantos FIXOS estão efetivamente trabalhando na data (antes de incluir plantonista).
   *   - >= 3 fixos: não inclui plantonista automaticamente; retira inclusão automática se existir.
   *   - < 3 fixos: inclui automaticamente um plantonista disponível (por função, independente do nome)
   *     exclusivamente no Intermediário (07h-11h / 16h-20h), respeitando retirada/edição manual por data.
   * - Em Segunda a Quinta: nunca inclui plantonista automaticamente (mesmo com < 3 fixos).
   * - Não muta rawDayObj (retorna cópia limpa).
   */
  reconcileDayObj(rawDayObj, dateKey, employeesList, store, options = {}) {
    const dateObj = this.parseIsoDate(dateKey);
    const dayOfWeek = dateObj.getDay();
    const dayNumber = dateObj.getDate();
    const isFriSatSun = (dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0);

    const employees = Array.isArray(employeesList) ? employeesList : (store?.getEmployees ? store.getEmployees() : []);
    const activePlantonistas = employees.filter(e => e && e.status !== 'INACTIVE' && this.isPlantonista(e));

    const slots = this.cloneSlotsArray(rawDayObj?.slots);
    const prevSlots = options.previousDayObj ? this.cloneSlotsArray(options.previousDayObj.slots) : null;
    const actions = [];

    // Conjunto de plantonistas retirados manualmente NESTA DATA ESPECÍFICA
    const baseRemoved = Array.isArray(rawDayObj?.manualPlantonistaRemoved)
      ? rawDayObj.manualPlantonistaRemoved
      : (Array.isArray(options.previousDayObj?.manualPlantonistaRemoved) ? options.previousDayObj.manualPlantonistaRemoved : []);
    const removedSet = new Set(baseRemoved.map(n => this.normalizeName(n)).filter(Boolean));
    let manualRemovedAll = Boolean(
      rawDayObj?.manualPlantonistaRemovedAll !== undefined
        ? rawDayObj.manualPlantonistaRemovedAll
        : options.previousDayObj?.manualPlantonistaRemovedAll
    );

    // 1. Evita duplicação do mesmo plantonista em múltiplos turnos na mesma data
    const seenWorkingPlantonistas = new Set();
    for (let t = 0; t < 3; t++) {
      slots[t] = slots[t].filter(w => {
        if (!this.isWorkerWorking(w)) return true;
        const isP = Boolean(w.isPlantonista || this.isPlantonistaByName(w.employeeName, employees));
        if (!isP) return true;
        w.isPlantonista = true;
        const norm = this.normalizeName(w.employeeName);
        if (seenWorkingPlantonistas.has(norm)) return false;
        seenWorkingPlantonistas.add(norm);
        return true;
      });
    }

    // 2. Conta quantos FIXOS (não-plantonistas) estão efetivamente trabalhando nesta data
    const workingFixedNames = new Set();
    for (let t = 0; t < 3; t++) {
      slots[t].forEach(w => {
        if (!this.isWorkerWorking(w)) return;
        const isP = Boolean(w.isPlantonista || this.isPlantonistaByName(w.employeeName, employees));
        if (!isP) {
          workingFixedNames.add(this.normalizeName(w.employeeName));
        }
      });
    }
    const workingFixedCount = workingFixedNames.size;

    // 3. Detecta inclusão/edição/retirada manual de plantonista nesta data
    if (seenWorkingPlantonistas.size > 0) {
      // Se o admin colocou de volta um plantonista nesta data, limpa o bloqueio manual dele
      seenWorkingPlantonistas.forEach(pNorm => removedSet.delete(pNorm));
      manualRemovedAll = false;
    }

    if (options.isManualEdit && prevSlots) {
      const prevWorkingPlantonistas = new Set();
      const prevAutoPlantonistas = new Set();
      for (let t = 0; t < 3; t++) {
        prevSlots[t].forEach(w => {
          if (!this.isWorkerWorking(w)) return;
          const isP = Boolean(w.isPlantonista || this.isPlantonistaByName(w.employeeName, employees));
          if (isP) {
            const norm = this.normalizeName(w.employeeName);
            prevWorkingPlantonistas.add(norm);
            if (w.autoPlantonista) prevAutoPlantonistas.add(norm);
          }
        });
      }

      // Se existia plantonista trabalhando antes e agora o admin removeu com < 3 fixos -> retirada manual expressa NESTA DATA!
      if (isFriSatSun && workingFixedCount < 3) {
        prevWorkingPlantonistas.forEach(pNorm => {
          if (!seenWorkingPlantonistas.has(pNorm)) {
            removedSet.add(pNorm);
          }
        });
        if (prevWorkingPlantonistas.size > 0 && seenWorkingPlantonistas.size === 0) {
          manualRemovedAll = true;
        }
      }

      // Se o admin editou horário ou moveu o plantonista de turno no modal -> vira ajuste manual nesta data!
      for (let t = 0; t < 3; t++) {
        slots[t].forEach(w => {
          if (!this.isWorkerWorking(w)) return;
          const isP = Boolean(w.isPlantonista || this.isPlantonistaByName(w.employeeName, employees));
          if (!isP) return;
          const norm = this.normalizeName(w.employeeName);
          if (w.customTime || t !== 1 || !prevAutoPlantonistas.has(norm)) {
            w.manualPlantonista = true;
            delete w.autoPlantonista;
          }
        });
      }
    }

    if (Array.isArray(options.forceManualRemovedNames)) {
      options.forceManualRemovedNames.forEach(n => {
        const norm = this.normalizeName(n);
        if (norm) removedSet.add(norm);
      });
      if (options.forceManualRemovedNames.length > 0 && seenWorkingPlantonistas.size === 0) {
        manualRemovedAll = true;
      }
    }

    // 4. Plantonistas disponíveis nesta data (ativos, sem férias na data e não marcados como folga/férias no dia)
    const isOnVacOrOffInDay = (emp) => {
      if (store?.isEmployeeOnVacationOnDate && store.isEmployeeOnVacationOnDate(emp, dateKey)) return true;
      const eNorm = this.normalizeName(emp.name);
      for (let t = 0; t < 3; t++) {
        if (slots[t].some(w => this.normalizeName(w.employeeName) === eNorm && (this.isWorkerVacation(w) || this.isWorkerDayOff(w)))) {
          return true;
        }
      }
      return false;
    };

    const availablePlantonistas = activePlantonistas.filter(p => !isOnVacOrOffInDay(p));

    // 4b. Na GERAÇÃO AUTOMÁTICA, com exatamente 2 fixos trabalhando, garante 1 na Abertura (Slot 0) e 1 no Fechamento (Slot 2).
    //     Em ajustes manuais (arraste ou modal), preserva integralmente os turnos escolhidos pelo administrador!
    if (options.isAutoGeneration && workingFixedCount === 2) {
      const countFixedIn = (t) => slots[t].filter(w =>
        this.isWorkerWorking(w) &&
        !w.isPlantonista &&
        !this.isPlantonistaByName(w.employeeName, employees)
      ).length;

      const moveOneFixed = (fromT, toT) => {
        const idx = slots[fromT].findIndex(w =>
          this.isWorkerWorking(w) &&
          !w.isPlantonista &&
          !this.isPlantonistaByName(w.employeeName, employees)
        );
        if (idx !== -1) {
          const [moved] = slots[fromT].splice(idx, 1);
          if (!moved.customTime) delete moved.periods;
          slots[toT].push(moved);
          return true;
        }
        return false;
      };

      if (countFixedIn(0) === 0) {
        if (countFixedIn(1) > 0) moveOneFixed(1, 0);
        else if (countFixedIn(2) > 1) moveOneFixed(2, 0);
      }
      if (countFixedIn(2) === 0) {
        if (countFixedIn(1) > 0) moveOneFixed(1, 2);
        else if (countFixedIn(0) > 1) moveOneFixed(0, 2);
      }
    }

    // 5. Aplica regra automática de Sexta a Domingo (vs Segunda a Quinta)
    if (!isFriSatSun) {
      // Segunda a Quinta: NUNCA inclui plantonista automaticamente (remove qualquer autoPlantonista antigo)
      for (let t = 0; t < 3; t++) {
        slots[t] = slots[t].filter(w => {
          if (w.autoPlantonista && !w.manualPlantonista) {
            actions.push({ type: 'AUTO_REMOVE', employeeName: w.employeeName, dateKey, reason: 'MON_THU' });
            return false;
          }
          return true;
        });
      }
    } else if (workingFixedCount >= 3) {
      // Sex-Dom com 3 ou mais fixos trabalhando: retira inclusão automática (preservando eventual ajuste manual)
      for (let t = 0; t < 3; t++) {
        slots[t] = slots[t].filter(w => {
          if (w.autoPlantonista && !w.manualPlantonista) {
            actions.push({ type: 'AUTO_REMOVE', employeeName: w.employeeName, dateKey, reason: 'ENOUGH_FIXED' });
            return false;
          }
          return true;
        });
      }
    } else {
      // Sex-Dom com menos de 3 fixos trabalhando (0, 1 ou 2)
      const alreadyHasWorkingPlantonista = seenWorkingPlantonistas.size > 0;
      if (!alreadyHasWorkingPlantonista && !manualRemovedAll) {
        const chosen = availablePlantonistas.find(p => !removedSet.has(this.normalizeName(p.name)));
        if (chosen) {
          const autoWorker = this.buildAutoPlantonistaWorker(chosen, dayOfWeek);
          slots[1].push(autoWorker);
          actions.push({
            type: 'AUTO_ADD',
            employeeName: autoWorker.employeeName,
            dateKey,
            workingFixedCount
          });
        }
      }
    }

    // 6. Garante recálculo oficial de horários/intervalos (preservando customTime por data)
    this.recalculateDayIntervals(slots);

    const reconciledDayObj = {
      dayNumber: rawDayObj?.dayNumber || dayNumber,
      dayOfWeek: rawDayObj?.dayOfWeek !== undefined ? rawDayObj.dayOfWeek : dayOfWeek,
      slots: slots.map(wList => ({ workers: wList }))
    };

    if (removedSet.size > 0) {
      reconciledDayObj.manualPlantonistaRemoved = Array.from(removedSet);
    }
    if (manualRemovedAll) {
      reconciledDayObj.manualPlantonistaRemovedAll = true;
    }

    return {
      dayObj: reconciledDayObj,
      actions,
      workingFixedCount
    };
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
      const pairA = [livia, natalia];
      const pairB = [matheus, salete];
      const ordered4 = [livia, matheus, natalia, salete];
      return { isStandardFour: true, pairA, pairB, ordered: ordered4 };
    }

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

    const refOpeningPair = isEvenWeek ? pairA : pairB;
    const refClosingPair = isEvenWeek ? pairB : pairA;
    const satWorkPair = refClosingPair;
    const sunWorkPair = refOpeningPair;

    const tueFriRoleByName = {};
    const baseWeekdayOffByName = {};
    const weekendOffByName = {};

    ordered.forEach((emp, idx) => {
      const normName = L2ScheduleRules.normalizeName(emp.name);
      if (ordered.length === 4) {
        const rolePos = (((idx + globalWeekIdx) % 4) + 4) % 4;
        tueFriRoleByName[normName] = rolePos === 3 ? 'COV' : rolePos;
        baseWeekdayOffByName[normName] = 2 + ((((idx + globalWeekIdx) % 4) + 4) % 4);
      } else {
        tueFriRoleByName[normName] = idx % 3;
        baseWeekdayOffByName[normName] = 2 + ((((idx + globalWeekIdx) % 4) + 4) % 4);
      }
      const inPairA = pairA.some(p => L2ScheduleRules.normalizeName(p.name) === normName);
      const worksSunday = isEvenWeek ? inPairA : !inPairA;
      weekendOffByName[normName] = worksSunday ? 6 : 0;
    });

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

    const isOnVac = (emp, dateKey) => Boolean(this.store?.isEmployeeOnVacationOnDate && this.store.isEmployeeOnVacationOnDate(emp, dateKey));

    // Regra de ANIVERSÁRIO na semana (Seg-Dom)
    ordered.forEach(emp => {
      const normName = L2ScheduleRules.normalizeName(emp.name);
      const bDayMonth = L2ScheduleRules.parseBirthdayDayMonth(emp.birthday);
      if (!bDayMonth) return;

      const bDateEntry = weekDates.find(wd => wd.dayNumber === bDayMonth.day && wd.month === bDayMonth.month);
      if (!bDateEntry) return;
      if (isOnVac(emp, bDateEntry.dateKey)) return;

      const offs = weekOffsByName[normName];
      const bDow = bDateEntry.dayOfWeek;
      if (bDow === offs.weekdayOffDow || bDow === offs.weekendOffDow) return;
      offs.weekdayOffDow = bDow;
      offs.movedByBirthday = true;
    });

    // Regra de FERIADO na Segunda-feira
    const monEntry = weekDates[0];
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
      return 1;
    }
    const offPair = (dayOfWeek === 6) ? weekPlan.sunWorkPair : weekPlan.satWorkPair;
    const idxInPair = offPair.findIndex(p => L2ScheduleRules.normalizeName(p.name) === norm);
    if (idxInPair === -1) return 0;
    const firstTurn = weekPlan.invertWeekendSlots ? 2 : 0;
    const secondTurn = weekPlan.invertWeekendSlots ? 0 : 2;
    return idxInPair === 0 ? firstTurn : secondTurn;
  }

  distributeWorkingFixed(workingFixed, dayOfWeek, weekPlan, team) {
    const slots = [[], [], []];
    const isWeekend = (dayOfWeek === 0 || dayOfWeek === 6);
    const workColor = isWeekend ? 'RED' : 'NORMAL';
    const count = workingFixed.length;
    if (count === 0) return slots;

    // Caso 1: Segunda-feira comum com 4 fixos -> 2 Abertura / 0 Interm / 2 Fechamento
    if (dayOfWeek === 1 && count === 4 && team.isStandardFour) {
      weekPlan.refOpeningPair.forEach(e => slots[0].push({ employeeName: e.name, color: 'NORMAL' }));
      weekPlan.refClosingPair.forEach(e => slots[2].push({ employeeName: e.name, color: 'NORMAL' }));
      return slots;
    }

    // Caso 2: Terça a Sexta comum com 3 fixos -> 1 Abertura / 1 Intermediário / 1 Fechamento
    if (dayOfWeek >= 2 && dayOfWeek <= 5 && count === 3 && team.isStandardFour) {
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

    // Caso 3: 2 fixos trabalhando (inclusive Sábado, Domingo ou Quinta/Sexta) -> SEMPRE 1 Abertura / 0 Interm / 1 Fechamento
    if (count === 2) {
      if (isWeekend) {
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
      } else {
        slots[0].push({ employeeName: workingFixed[0].name, color: workColor });
        slots[2].push({ employeeName: workingFixed[1].name, color: workColor });
      }
      return slots;
    }

    // Caso 4: 4 fixos em qualquer dia -> 2/0/2 com duplas balanceadas (Novato + Experiente)
    if (count === 4) {
      const [g1, g2] = this.formBalancedPairs(workingFixed, team.pairA, team.pairB);
      const openGroup = weekPlan.isEvenWeek ? g1 : g2;
      const closeGroup = weekPlan.isEvenWeek ? g2 : g1;
      openGroup.forEach(e => slots[0].push({ employeeName: e.name, color: workColor }));
      closeGroup.forEach(e => slots[2].push({ employeeName: e.name, color: workColor }));
      return slots;
    }

    // Caso Geral: 1 -> 1/0/0, 3 -> 1/1/1, 5 -> 2/1/2, 6 -> 2/2/2
    const caps = L2ScheduleRules.getDistributionCounts(count);
    const unplaced = [];

    if (dayOfWeek >= 2 && dayOfWeek <= 5) {
      workingFixed.forEach(emp => {
        const norm = L2ScheduleRules.normalizeName(emp.name);
        const role = weekPlan.tueFriRoleByName[norm];
        if ((role === 0 || role === 1 || role === 2) && slots[role].length < caps[role]) {
          slots[role].push({ employeeName: emp.name, color: workColor });
        } else {
          unplaced.push(emp);
        }
      });
    } else {
      workingFixed.forEach(e => unplaced.push(e));
    }

    const fillOrder = [0, 2, 1];
    while (unplaced.length > 0) {
      let placed = false;
      for (const t of fillOrder) {
        if (slots[t].length < caps[t] && unplaced.length > 0) {
          let pickIdx = 0;
          if (slots[t].length === 1 && unplaced.length > 1) {
            const firstIsNovice = L2ScheduleRules.isNoviceEmployee({ name: slots[t][0].employeeName });
            const compIdx = unplaced.findIndex(item => L2ScheduleRules.isNoviceEmployee(item) !== firstIsNovice);
            if (compIdx !== -1) pickIdx = compIdx;
          }
          const picked = unplaced.splice(pickIdx, 1)[0];
          slots[t].push({ employeeName: picked.name, color: workColor });
          placed = true;
        }
      }
      if (!placed) {
        const leftover = unplaced.shift();
        slots[1].push({ employeeName: leftover.name, color: workColor });
      }
    }

    return slots;
  }

  /**
   * Correção 1:
   * Aplica preferências individuais SOMENTE se a distribuição final continuar correta e
   * NUNCA deixando Abertura (0) ou Fechamento (2) vazios.
   * Só executa troca 1-para-1 válida entre colaboradores FIXOS trabalhando, preservando
   * as contagens aprovadas e a composição Novato+Experiente das duplas.
   */
  enforceShiftPreferences(slots, dayOfWeek, fixedEmpsList) {
    if (!fixedEmpsList || fixedEmpsList.length === 0) return;

    const getFixedWorkersInSlot = (sIdx) => slots[sIdx].filter(w =>
      L2ScheduleRules.isWorkerWorking(w) &&
      !w.isPlantonista &&
      !L2ScheduleRules.isPlantonistaByName(w.employeeName, fixedEmpsList)
    );

    const isBalancedPairIfTwo = (workerList) => {
      if (workerList.length !== 2) return true;
      const hasNoviceInTeam = fixedEmpsList.some(e => L2ScheduleRules.isNoviceEmployee(e));
      const hasExpInTeam = fixedEmpsList.some(e => L2ScheduleRules.isExperiencedEmployee(e));
      if (!hasNoviceInTeam || !hasExpInTeam) return true;
      const n0 = L2ScheduleRules.isNoviceEmployee({ name: workerList[0].employeeName });
      const n1 = L2ScheduleRules.isNoviceEmployee({ name: workerList[1].employeeName });
      return n0 !== n1;
    };

    const getPreferredSlotForEmp = (emp) => {
      if (!emp || !emp.prefShift || emp.prefShift === 'NONE' || L2ScheduleRules.isPlantonista(emp)) return -1;
      if (emp.prefShift === 'NIGHT_WEEKDAY') {
        if (dayOfWeek >= 1 && dayOfWeek <= 4) return 2;
        if (dayOfWeek === 5) return 0;
        return -1;
      }
      if (emp.prefShift === 'SHIFT_1') return 0;
      if (emp.prefShift === 'SHIFT_2') return 1;
      if (emp.prefShift === 'SHIFT_3') return 2;
      return -1;
    };

    const totalFixedWorking = getFixedWorkersInSlot(0).length + getFixedWorkersInSlot(1).length + getFixedWorkersInSlot(2).length;
    if (totalFixedWorking < 2) return;

    fixedEmpsList.forEach(emp => {
      const targetSlotIdx = getPreferredSlotForEmp(emp);
      if (targetSlotIdx === -1) return;

      const empNorm = L2ScheduleRules.normalizeName(emp.name);
      let currentSlotIdx = -1;
      let workerIdxInSlot = -1;
      for (let s = 0; s < 3; s++) {
        const idx = slots[s].findIndex(w =>
          L2ScheduleRules.normalizeName(w.employeeName) === empNorm &&
          L2ScheduleRules.isWorkerWorking(w) &&
          !w.isPlantonista
        );
        if (idx !== -1) {
          currentSlotIdx = s;
          workerIdxInSlot = idx;
          break;
        }
      }
      if (currentSlotIdx === -1 || currentSlotIdx === targetSlotIdx) return;

      // Com apenas 2 fixos trabalhando (1 Abertura / 1 Fechamento), nunca mover fixo para Intermediário (Slot 1)
      if (totalFixedWorking === 2 && targetSlotIdx === 1) return;

      // Só realiza troca 1-para-1 com outro FIXO trabalhando que esteja no turno desejado (nunca esvazia turno!)
      const candidateIndices = [];
      for (let i = 0; i < slots[targetSlotIdx].length; i++) {
        const tw = slots[targetSlotIdx][i];
        if (!L2ScheduleRules.isWorkerWorking(tw) || tw.isPlantonista) continue;
        const targetEmp = fixedEmpsList.find(e => L2ScheduleRules.normalizeName(e.name) === L2ScheduleRules.normalizeName(tw.employeeName));
        if (!targetEmp || L2ScheduleRules.isPlantonista(targetEmp)) continue;
        const targetPref = getPreferredSlotForEmp(targetEmp);
        // Só troca se o colega não tiver preferência fixa pelo turno atual dele (ou preferir justamente o turno de origem)
        if (targetPref === -1 || targetPref === currentSlotIdx) {
          candidateIndices.push(i);
        }
      }

      for (const candIdx of candidateIndices) {
        // Simula a troca 1-para-1 e valida invariantes (distribuição e pareamento Novato+Experiente)
        const testSrc = [...getFixedWorkersInSlot(currentSlotIdx)];
        const testDst = [...getFixedWorkersInSlot(targetSlotIdx)];
        const movingW = slots[currentSlotIdx][workerIdxInSlot];
        const swappingW = slots[targetSlotIdx][candIdx];

        const srcPos = testSrc.indexOf(movingW);
        const dstPos = testDst.indexOf(swappingW);
        if (srcPos === -1 || dstPos === -1) continue;

        testSrc[srcPos] = swappingW;
        testDst[dstPos] = movingW;

        if (!isBalancedPairIfTwo(testSrc) || !isBalancedPairIfTwo(testDst)) {
          continue;
        }

        // Troca aprovada: mantém exatamente a mesma distribuição de turnos
        slots[currentSlotIdx][workerIdxInSlot] = swappingW;
        slots[targetSlotIdx][candIdx] = movingW;
        break;
      }
    });

    // Verificação final de invariantes: com >= 2 fixos trabalhando, Abertura (0) e Fechamento (2) nunca podem ficar vazios
    this.verifyAndRepairFixedCoverage(slots, fixedEmpsList);
  }

  verifyAndRepairFixedCoverage(slots, fixedEmpsList) {
    const getFixed = (sIdx) => slots[sIdx].filter(w =>
      L2ScheduleRules.isWorkerWorking(w) &&
      !w.isPlantonista &&
      !L2ScheduleRules.isPlantonistaByName(w.employeeName, fixedEmpsList)
    );

    const totalFixed = getFixed(0).length + getFixed(1).length + getFixed(2).length;
    if (totalFixed < 2) return;

    const targetCaps = L2ScheduleRules.getDistributionCounts(totalFixed);

    // Garante obrigatoriamente Abertura (0) >= targetCaps[0] e Fechamento (2) >= targetCaps[2]
    const moveOneFixed = (fromSlot, toSlot) => {
      const idx = slots[fromSlot].findIndex(w =>
        L2ScheduleRules.isWorkerWorking(w) &&
        !w.isPlantonista &&
        !L2ScheduleRules.isPlantonistaByName(w.employeeName, fixedEmpsList)
      );
      if (idx !== -1) {
        const [moved] = slots[fromSlot].splice(idx, 1);
        slots[toSlot].push(moved);
        return true;
      }
      return false;
    };

    for (const reqSlot of [0, 2, 1]) {
      while (getFixed(reqSlot).length < targetCaps[reqSlot]) {
        const donorSlot = [1, 0, 2].find(s => s !== reqSlot && getFixed(s).length > targetCaps[s]);
        if (donorSlot === undefined) break;
        if (!moveOneFixed(donorSlot, reqSlot)) break;
      }
    }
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

      // Classifica os FIXOS do dia: Férias, Folga ou Trabalho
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

      // Plantonistas em férias aparecem apenas na linha do meio em vermelho riscado (não entram como trabalhando)
      plantonistas.forEach(p => {
        const onVac = Boolean(this.store?.isEmployeeOnVacationOnDate && this.store.isEmployeeOnVacationOnDate(p, dayKey));
        if (onVac) {
          vacationList.push(p);
        }
      });

      // 1. Distribui os FIXOS efetivamente trabalhando (antes de acrescentar plantonista)
      const slots = this.distributeWorkingFixed(workingFixed, dayOfWeek, weekPlan, team);

      // 2. Aplica preferências individuais dos fixos garantindo Abertura e Fechamento (Correção 1)
      this.enforceShiftPreferences(slots, dayOfWeek, team.ordered);

      // 3. Adiciona nomes em FOLGA (verde riscado) no turno previsto (inclusive sábado/domingo), sem contar como trabalho
      dayOffList.forEach(emp => {
        const expectedTurn = this.getExpectedTurnForDayOff(emp, dayOfWeek, weekPlan);
        slots[expectedTurn].push({
          employeeName: emp.name,
          color: 'GREEN',
          isDayOff: true
        });
      });

      // 4. Adiciona nomes em FÉRIAS (vermelho riscado) na linha do meio (2º turno / Slot 1), sem contar como trabalho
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

      // 5. Reconciliação automática do Plantonista por função (Sex-Dom com < 3 fixos -> Intermediário 07h-11h / 16h-20h)
      //    e cálculo oficial de horários e intervalos (Correção 2)
      const { dayObj } = L2ScheduleRules.reconcileDayObj(
        {
          dayNumber: day,
          dayOfWeek: dayOfWeek,
          slots: slots.map(turnWorkers => ({ workers: turnWorkers }))
        },
        dayKey,
        activeEmployees,
        this.store,
        { isManualEdit: false, isAutoGeneration: true }
      );

      daysSchedule[dayKey] = dayObj;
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
}

/**
 * L2ScheduleValidator - Motor de Avisos Informativos:
 * - Aviso A: Domingos Consecutivos (cruzando meses + limite individual por sexo)
 * - Aviso B: Menos de 2 Folgas Semanais (conta apenas folgas explicitamente registradas;
 *            diferencia dia trabalhado, folga explícita, férias, dia gerado sem atribuição e
 *            parte da semana ainda não gerada!)
 * - Aviso C: Mais de 40h Semanais (exato em minutos; 40h00 OK, 40h01 avisa)
 * - Avisos de Cobertura/Reforço (Sex-Dom com < 3 fixos sem plantonista disponível ou < 2 fixos com turno descoberto)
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
    const ym = dateKey.slice(0, 7);
    const monthHasSchedule = this.hasScheduleDataForMonth(allSchedules, ym);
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

    let status = 'UNGENERATED';
    if (isWorking) status = 'WORKED';
    else if (isVacation) status = 'VACATION';
    else if (isExplicitDayOff) status = 'EXPLICIT_DAY_OFF';
    else if (monthHasSchedule && Boolean(dayData)) status = 'UNASSIGNED';

    return {
      monthHasSchedule,
      hasDayRecord: Boolean(dayData),
      status,
      isWorking,
      isExplicitDayOff,
      isVacation,
      netMinutes
    };
  }

  evaluate({ allSchedules, targetYearMonth = null, targetDateKeys = null, employees = null, explicitDraftDateKeys = null }) {
    const warnings = [];
    const schedulesMap = allSchedules || (this.store?.getAllSchedules ? this.store.getAllSchedules() : {});
    const allEmps = Array.isArray(employees) ? employees : (this.store?.getEmployees ? this.store.getEmployees() : []);
    const activeEmps = allEmps.filter(e => e && e.status !== 'INACTIVE');
    const fixedEmps = activeEmps.filter(e => !L2ScheduleRules.isPlantonista(e));
    if (fixedEmps.length === 0) return warnings;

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
            exceedsIndividualLimit = true;
            message += ' Também excede o limite individual (Feminino: referência de trabalhar 1 domingo e folgar no seguinte).';
          } else if (emp.gender === 'M') {
            if (runDates.length >= 3) {
              exceedsIndividualLimit = true;
              message += ' Também excede o limite individual (Masculino: deve haver ao menos 1 domingo de folga em qualquer sequência de 3 domingos).';
            }
          } else {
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
    // AVISO B — MENOS DE DUAS FOLGAS NA SEMANA (Correção 3)
    // Diferencia: dia trabalhado, folga explícita, férias, dia gerado sem atribuição e
    // parte da semana ainda não gerada!
    // AVISO C — MAIS DE 40 HORAS NA SEMANA (em minutos exatos; 40h01 já avisa)
    // =========================================================================
    sortedWeekKeys.forEach(monKey => {
      const { weekDates } = weeksMap.get(monKey);
      const monBr = L2ScheduleRules.formatDateBrShort(weekDates[0].dateKey);
      const sunBr = L2ScheduleRules.formatDateBrShort(weekDates[6].dateKey);

      fixedEmps.forEach(emp => {
        let workedDaysCount = 0;
        let weekNetMinutes = 0;
        const explicitOffDates = [];
        const vacationDates = [];
        const unassignedDates = [];
        const ungeneratedDates = [];

        weekDates.forEach(wd => {
          const sum = this.getEmployeeDaySummary(emp, wd.dateKey, schedulesMap);
          if (sum.status === 'WORKED') {
            workedDaysCount++;
            weekNetMinutes += sum.netMinutes;
          } else if (sum.status === 'VACATION') {
            vacationDates.push(wd);
          } else if (sum.status === 'EXPLICIT_DAY_OFF') {
            explicitOffDates.push(wd);
          } else if (sum.status === 'UNASSIGNED') {
            unassignedDates.push(wd);
          } else {
            ungeneratedDates.push(wd);
          }
        });

        if (workedDaysCount === 0) return;

        // AVISO DE 6º DIA DE TRABALHO NA SEMANA (Segunda a Domingo, inclusive virada de mês/ano)
        // Dispara com 6 ou 7 datas distintas trabalhadas, mesmo quando o total de horas estiver <= 40h!
        if (workedDaysCount >= 6) {
          warnings.push({
            code: 'SIXTH_WORK_DAY',
            severity: 'warning',
            employeeName: emp.name,
            weekStart: weekDates[0].dateKey,
            weekEnd: weekDates[6].dateKey,
            workedDaysCount,
            message: `${emp.name} ficará escalado(a) em ${workedDaysCount} dias na semana de ${monBr} a ${sunBr}. A escala 5x2 prevê 5 dias de trabalho.`
          });
        }

        // Conta como folga APENAS datas explicitamente registradas como folga;
        // férias são tratadas como afastamento para evitar aviso indevido.
        // Dias já gerados sem atribuição NÃO completam as duas folgas do 5x2!
        // Se parte da semana ainda não tiver escala gerada, não acusa falta de folga com base nesses dias não gerados.
        const effectiveRestCount = explicitOffDates.length + vacationDates.length;
        const canStillReachTwoOff = (ungeneratedDates.length > 0 && unassignedDates.length === 0 && (effectiveRestCount + ungeneratedDates.length) >= 2);

        if (effectiveRestCount < 2 && !canStillReachTwoOff) {
          const folgasNum = explicitOffDates.length;
          const folgasTxt = folgasNum === 0
            ? 'nenhuma das 2 folgas (0 de 2)'
            : `apenas ${folgasNum} das 2 folgas`;

          let message = `${emp.name} tem ${folgasTxt} na semana de ${monBr} a ${sunBr}.`;

          if (unassignedDates.length > 0) {
            const formattedUnassigned = unassignedDates.map(wd =>
              `${L2ScheduleRules.WEEKDAY_NAMES[wd.dayOfWeek]}, ${L2ScheduleRules.formatDateBrShort(wd.dateKey)}`
            );
            if (formattedUnassigned.length === 1) {
              message += ` ${formattedUnassigned[0]}, está sem atribuição.`;
            } else {
              const last = formattedUnassigned.pop();
              message += ` ${formattedUnassigned.join('; ')} e ${last} estão sem atribuição.`;
            }
          }

          if (ungeneratedDates.length > 0) {
            const firstUng = L2ScheduleRules.formatDateBrShort(ungeneratedDates[0].dateKey);
            const lastUng = L2ScheduleRules.formatDateBrShort(ungeneratedDates[ungeneratedDates.length - 1].dateKey);
            const rangeText = firstUng === lastUng ? firstUng : `${firstUng} a ${lastUng}`;
            message += ` Semana incompleta: parte da semana (${rangeText}) ainda não foi gerada.`;
          }

          warnings.push({
            code: 'LOW_DAYS_OFF',
            severity: (folgasNum === 0 && ungeneratedDates.length === 0) ? 'error' : 'warning',
            employeeName: emp.name,
            weekStart: weekDates[0].dateKey,
            weekEnd: weekDates[6].dateKey,
            daysOffCount: folgasNum,
            vacationDaysCount: vacationDates.length,
            unassignedDates: unassignedDates.map(wd => wd.dateKey),
            ungeneratedDates: ungeneratedDates.map(wd => wd.dateKey),
            isIncompleteWeek: ungeneratedDates.length > 0,
            message
          });
        }

        // AVISO C: Mais de 42h na semana para fixos (2520 min = 42h00 normal; 2521 min = 42h01 avisa!)
        if (weekNetMinutes > L2ScheduleRules.WEEKLY_LIMIT_MINUTES) {
          const excessMinutes = weekNetMinutes - L2ScheduleRules.WEEKLY_LIMIT_MINUTES;
          const totalLabel = L2ScheduleRules.formatMinutesToLabel(weekNetMinutes);
          const excessLabel = L2ScheduleRules.formatExcessMinutesLabel(excessMinutes);
          warnings.push({
            code: 'WEEKLY_OVERTIME',
            severity: 'error',
            employeeName: emp.name,
            weekStart: weekDates[0].dateKey,
            weekEnd: weekDates[6].dateKey,
            totalMinutes: weekNetMinutes,
            excessMinutes,
            message: `${emp.name} está escalado(a) para ${totalLabel} na semana de ${monBr} a ${sunBr}, ${excessLabel} acima das 42h.`
          });
        }
      });

      const isDateGen = (wd) => {
        const ym = wd.dateKey.slice(0, 7);
        return this.hasScheduleDataForMonth(schedulesMap, ym) && Boolean(this.getDayFromSchedulesMap(schedulesMap, wd.dateKey));
      };
      const ungenInWeek = weekDates.filter(wd => !isDateGen(wd));
      const genInWeek = weekDates.filter(wd => isDateGen(wd));
      if (ungenInWeek.length > 0 && genInWeek.length > 0) {
        const firstUng = L2ScheduleRules.formatDateBrShort(ungenInWeek[0].dateKey);
        const lastUng = L2ScheduleRules.formatDateBrShort(ungenInWeek[ungenInWeek.length - 1].dateKey);
        const rangeText = firstUng === lastUng ? firstUng : `${firstUng} a ${lastUng}`;
        warnings.push({
          code: 'INCOMPLETE_WEEK',
          severity: 'warning',
          weekStart: weekDates[0].dateKey,
          weekEnd: weekDates[6].dateKey,
          ungeneratedDates: ungenInWeek.map(wd => wd.dateKey),
          message: `Semana incompleta (${monBr} a ${sunBr}): parte da semana (${rangeText}) ainda não foi gerada — totais parciais.`
        });
      }
    });

    // =========================================================================
    // AVISOS DE COBERTURA / REFORÇO (Correção 2 — Sexta a Domingo com < 3 fixos)
    // =========================================================================
    inspectDateKeys.forEach(dk => {
      const ym = dk.slice(0, 7);
      if (!this.hasScheduleDataForMonth(schedulesMap, ym)) return;
      const dayData = this.getDayFromSchedulesMap(schedulesMap, dk);
      if (!dayData) return;

      const dt = L2ScheduleRules.parseIsoDate(dk);
      const dow = dt.getDay();
      if (dow !== 5 && dow !== 6 && dow !== 0) return;

      const slots = this.getDayWorkersNormalized(dayData);
      const dayHasAnyEntry = slots.some(list => list.length > 0);
      if (!dayHasAnyEntry) return;

      const workingFixedNames = new Set();
      let workingPlantonistaCount = 0;
      let workingOpenCount = 0;
      let workingCloseCount = 0;

      for (let t = 0; t < 3; t++) {
        slots[t].forEach(w => {
          if (!L2ScheduleRules.isWorkerWorking(w)) return;
          if (t === 0) workingOpenCount++;
          if (t === 2) workingCloseCount++;
          const isP = Boolean(w.isPlantonista || L2ScheduleRules.isPlantonistaByName(w.employeeName, allEmps));
          if (isP) workingPlantonistaCount++;
          else workingFixedNames.add(L2ScheduleRules.normalizeName(w.employeeName));
        });
      }

      const workingFixedCount = workingFixedNames.size;
      const dayName = L2ScheduleRules.WEEKDAY_NAMES[dow];
      const brDate = L2ScheduleRules.formatDateBrShort(dk);

      // Com 1 ou 0 fixos -> sinaliza turnos obrigatórios descobertos (Abertura e/ou Fechamento)
      if (workingFixedCount <= 1) {
        const missingTurns = [];
        if (workingOpenCount === 0) missingTurns.push('Abertura');
        if (workingCloseCount === 0) missingTurns.push('Fechamento');
        if (missingTurns.length > 0) {
          warnings.push({
            code: 'UNCOVERED_TURNS',
            severity: 'error',
            dateKey: dk,
            workingFixedCount,
            missingTurns,
            message: `Turnos descobertos em ${dayName}, ${brDate}: apenas ${workingFixedCount} fixo(s) trabalhando. Falta cobertura na ${missingTurns.join(' e no ')}.`
          });
        }
      }

      // Com < 3 fixos e sem plantonista trabalhando -> sinaliza necessidade de reforço (férias/indisponibilidade ou retirada manual)
      if (workingFixedCount < 3 && workingPlantonistaCount === 0) {
        const wasManualRemoval = Boolean(
          dayData.manualPlantonistaRemovedAll ||
          (Array.isArray(dayData.manualPlantonistaRemoved) && dayData.manualPlantonistaRemoved.length > 0)
        );
        const detail = wasManualRemoval
          ? 'plantonista retirado manualmente nesta data'
          : 'plantonista de férias ou indisponível na data';
        warnings.push({
          code: 'REINFORCEMENT_NEEDED',
          severity: 'warning',
          dateKey: dk,
          workingFixedCount,
          wasManualRemoval,
          message: `Necessidade de reforço em ${dayName}, ${brDate}: apenas ${workingFixedCount} fixo(s) trabalhando (${detail}).`
        });
      }
    });

    // =========================================================================
    // AVISO D — FARMÁCIA SEM COBERTURA NO EXPEDIENTE (07:00 às 22:00 ou horário da data)
    // Conta fixos e plantonistas efetivamente trabalhando, descontando intervalos,
    // tempo entre períodos do turno quebrado, folgas e férias.
    // =========================================================================
    const explicitDraftSet = new Set(Array.isArray(explicitDraftDateKeys) ? explicitDraftDateKeys : []);
    inspectDateKeys.forEach(dk => {
      const ym = dk.slice(0, 7);
      if (ym < L2ScheduleRules.EFFECTIVE_FROM) return;
      const monthGenerated = this.hasScheduleDataForMonth(schedulesMap, ym);
      const isDraft = explicitDraftSet.has(dk);
      if (!monthGenerated && !isDraft) return;

      const dayData = this.getDayFromSchedulesMap(schedulesMap, dk);
      if (!dayData && !isDraft) return;

      const cov = L2ScheduleRules.analyzeDayCoverage(dayData, dk, true);
      if (cov.gaps.length > 0) {
        warnings.push({
          code: 'PHARMACY_NO_COVERAGE',
          severity: 'error',
          dateKey: dk,
          gaps: cov.gaps,
          operatingHours: cov.operatingHours,
          message: cov.message
        });
      }
    });

    return warnings;
  }
}

const scheduler = new PharmacyScheduler(window.store);
window.L2ScheduleRules = L2ScheduleRules;
window.scheduler = scheduler;
window.scheduleValidator = new L2ScheduleValidator(window.store);
