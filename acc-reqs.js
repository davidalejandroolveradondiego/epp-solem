/* Requisitos de acceso a la PSFV Solem 1 y Solem 2 (IT-GOMX-SOLEM-007, act. noviembre 2025)
   Archivo compartido: lo usan la app, la página de la liga para contratistas y el servidor. */
var ACC_REQS = {
  empresa: [
    { k: 'repse', n: 'REPSE (Registro de Prestadoras de Servicios Especializados u Obras Especializadas)' },
    { k: 'sua_cuotas', n: 'SUA · Cédula de determinación de cuotas' },
    { k: 'sua_obrero', n: 'SUA · Cédula de determinación de cuotas obrero-patronales, aportaciones y amortizaciones (INFONAVIT el mes que aplique)' },
    { k: 'sua_resumen', n: 'SUA · Resumen de liquidación' },
    { k: 'sua_pago', n: 'SUA · Comprobante de pago de cuotas obrero-patronales' },
    { k: 'op_imss', n: 'Opinión positiva de cumplimiento de obligaciones · IMSS' },
    { k: 'op_sat', n: 'Opinión positiva de cumplimiento de obligaciones · SAT' },
    { k: 'op_infonavit', n: 'Opinión positiva de cumplimiento de obligaciones · INFONAVIT' },
    { k: 'reg_patronal', n: 'Registro patronal actualizado' },
    { k: 'prima', n: 'Determinación de prima de riesgo actualizada' },
    { k: 'poliza_rc', n: 'Póliza de responsabilidad civil (de acuerdo con lo estipulado en contrato)' },
    { k: 'ficha', n: 'Ficha de registro (Excel compartido)', opt: 1 }
  ],
  tecnica: [
    { k: 'planning', n: 'Planning y/o cronograma de actividades' },
    { k: 'procedimientos', n: 'Procedimientos de las actividades / pruebas a ejecutar' },
    { k: 'formatos', n: 'Formatos de registros de ejecución de cada actividad' },
    { k: 'calibracion', n: 'Certificados de calibración vigentes de equipos de medición y prueba (EMA o CENAM)', opt: 1 },
    { k: 'certificaciones', n: 'Certificaciones de la empresa y personal (normatividad internacional y mexicana)', opt: 1 },
    { k: 'otros', n: 'Otra información de apoyo', opt: 1 }
  ],
  personal: [
    { k: 'foto', n: 'Fotografía reciente de la persona (de frente, rostro descubierto, tipo credencial)', foto: 1 },
    { k: 'imss', n: 'Alta IMSS y/o vigencia de derechos y SUA con su comprobante de pago más reciente', cond: 'nacional', max: 3 },
    { k: 'gmm_int', n: 'Póliza de seguro de gastos médicos internacional', cond: 'extranjero' },
    { k: 'migratorio', n: 'Documentación del trámite para realizar actividades en México (SRE)', cond: 'extranjero' },
    { k: 'id', n: 'Identificación oficial con fotografía (INE / pasaporte)' },
    { k: 'medico', n: 'Certificado médico reciente: "apto para laborar", alergias y enfermedades crónicas' },
    { k: 'epp', n: 'Comprobante de recepción de EPP y EPPE' },
    { k: 'dc3', n: 'Constancia de habilidades laborales DC-3 (trabajo específico)', cond: 'especifico', max: 10 },
    { k: 'licencia', n: 'Licencia de conducir', cond: 'conductor' }
  ],
  visita: [
    { k: 'foto', n: 'Fotografía reciente de la persona (de frente, rostro descubierto, tipo credencial)', foto: 1 },
    { k: 'id', n: 'Identificación oficial con fotografía (INE / pasaporte)' },
    { k: 'imss', n: 'Alta del IMSS y/o SUA con su comprobante de pago más reciente', cond: 'nacional', max: 3 },
    { k: 'gmm_int', n: 'Póliza de seguro de gastos médicos internacional', cond: 'extranjero' }
  ],
  vehiculo: [
    { k: 'foto', n: 'Fotografía del vehículo donde se vean las placas', foto: 1 },
    { k: 'tarjeta', n: 'Tarjeta de circulación' },
    { k: 'poliza', n: 'Póliza de seguro' },
    { k: 'mantto', n: 'Mantenimiento del vehículo (bitácora o documento que lo acredite)', opt: 1 },
    { k: 'extintor', n: 'Extintor (foto con su etiqueta vigente)', opt: 1 }
  ],
  maquinaria: [
    { k: 'foto', n: 'Fotografía del equipo / maquinaria', foto: 1 },
    { k: 'titulo', n: 'Título de propiedad' },
    { k: 'poliza_rc', n: 'Póliza de responsabilidad civil' },
    { k: 'mantto', n: 'Mantenimiento de la maquinaria (bitácora o documento que lo acredite)' },
    { k: 'dc3_op', n: 'DC-3 de manejo de maquinaria pesada del operador', max: 10 }
  ]
};
// Por ahora NO se pide la documentación de la empresa ni la técnica (solo personal, visitas, vehículos y maquinaria). Cambiar a true para activarla.
var ACC_DOCS_EMPRESA = false;
// Número máximo de archivos que se pueden subir juntos en un requisito (por omisión, 1)
function accReqMax(r) { return (r && r.max) || 1; }
var ACC_TIPOS = { personal: 'Personal', visita: 'Visitas', vehiculo: 'Vehículos', maquinaria: 'Maquinaria' };
var ACC_TIPO1 = { personal: 'Persona', visita: 'Visita', vehiculo: 'Vehículo', maquinaria: 'Maquinaria' };

function accHoy() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
// Requisitos que el coordinador deshabilitó para una empresa ('empresa:repse', 'tecnica:planning', 'induccion'…)
function accOff(emp) { return String((emp && emp.req_off) || '').split(',').filter(function (x) { return x; }); }
function accFmt(d) { var p = String(d || '').slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
// La inducción de planta vale 12 meses
function accIndVence(it) { var d = String((it && it.induccion) || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return ''; return (Number(d.slice(0, 4)) + 1) + d.slice(4); }
// Requisitos que aplican a un renglón (empresa: grupo 'empresa'/'tecnica'; si no, el tipo del elemento). off: deshabilitados por el coordinador
function accReqsFor(grupo, it, off) {
  return (ACC_REQS[grupo] || []).filter(function (r) {
    if (!it && off && off.indexOf(grupo + ':' + r.k) >= 0) return false;
    if (!r.cond) return true;
    var ext = it && it.extranjero === 'Sí';
    if (r.cond === 'nacional') return !ext;
    if (r.cond === 'extranjero') return ext;
    if (r.cond === 'especifico') return it && it.especifico === 'Sí';
    if (r.cond === 'conductor') return it && it.conductor === 'Sí';
    return true;
  });
}
// Estado de un requisito: el documento más reciente decide
function accDocState(docs, empId, itemId, req) {
  var list = docs.filter(function (d) { return d.eliminado !== 'TRUE' && d.empresa_id === empId && (d.item_id || '') === (itemId || '') && d.req === req; })
    .sort(function (a, b) { return String(b.subido_en).localeCompare(String(a.subido_en)); });
  var d = list[0];
  if (!d) return { s: 'Falta' };
  if (d.estado === 'Aprobado' && d.vence && d.vence < accHoy()) return { s: 'Vencido', d: d };
  return { s: d.estado || 'Por revisar', d: d };
}
// Estado de un grupo de requisitos: {s, falta:[], revisar:n}
function accGroupStatus(docs, empId, itemId, grupo, it, off) {
  var reqs = accReqsFor(grupo, it, off), falta = [], revisar = 0, ok = 0, total = 0;
  reqs.forEach(function (r) {
    var st = accDocState(docs, empId, itemId, (itemId ? '' : grupo + ':') + r.k);
    if (st.s === 'Por revisar') revisar++;
    if (r.opt) return;
    total++;
    if (st.s === 'Aprobado') ok++;
    else if (st.s !== 'Por revisar') falta.push(r.n + (st.s === 'Falta' ? '' : ' (' + st.s.toLowerCase() + ')'));
  });
  var s = falta.length ? 'Incompleto' : (ok < total ? 'En revisión' : 'Completo');
  return { s: s, falta: falta, revisar: revisar, ok: ok, total: total };
}
// ¿Puede entrar? Personal: sus documentos + inducción vigente (12 meses, si aplica) + (contratistas) documentación de la empresa al corriente
function accItemStatus(docs, emp, it) {
  var off = accOff(emp);
  var g = accGroupStatus(docs, emp.id, it.id, it.tipo, it);
  var motivos = g.falta.slice();
  if (g.s === 'En revisión') motivos.push('Documentos en revisión');
  if (it.tipo === 'personal' && off.indexOf('induccion') < 0) {
    if (!it.induccion) motivos.push('Falta la inducción de planta');
    else if (accIndVence(it) < accHoy()) motivos.push('Inducción de planta vencida el ' + accFmt(accIndVence(it)) + ': debe tomarla de nuevo');
  }
  if (ACC_DOCS_EMPRESA && emp.tipo !== 'Propia' && it.tipo === 'personal') {
    var e = accGroupStatus(docs, emp.id, '', 'empresa', null, off);
    if (e.s !== 'Completo') motivos.push('La empresa tiene documentación pendiente');
  }
  return { autorizado: !motivos.length, motivos: motivos, docs: g };
}

// Contenido del QR de acceso: identifica a la persona / vehículo y su clave; el lector calcula el estado con los datos del teléfono
function accQrText(it) { return 'SOLEMACC|' + it.id + '|' + it.qr; }
function accQrParse(t) { var p = String(t || '').trim().split('|'); return p.length === 3 && p[0] === 'SOLEMACC' ? { id: p[1], qr: p[2] } : null; }
// Liga a la página para ver / descargar / imprimir el QR (los datos van después del #: no se envían a ningún servidor)
function accQrLink(base, it, empresa) {
  var o = { t: accQrText(it), n: it.nombre, d: it.detalle || '', e: empresa, k: ACC_TIPO1[it.tipo] || '' };
  var b = btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return base + 'qr.html#' + b;
}
