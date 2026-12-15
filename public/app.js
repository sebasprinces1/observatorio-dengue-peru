let chartSemanal = null;
let chartTop = null;

document.addEventListener('DOMContentLoaded', async () => {
  await cargarResumen();
  await cargarTopDepartamentos();
  await cargarCurvaSemanal('');
  await cargarTablaDetalle('', '');

  const selectDepto = document.getElementById('filtroDepto');
  const selectRiesgo = document.getElementById('filtroRiesgo');

  selectDepto.addEventListener('change', async () => {
    const depto = selectDepto.value;
    const riesgo = selectRiesgo.value;
    await cargarCurvaSemanal(depto);
    await cargarTablaDetalle(depto, riesgo);
  });

  selectRiesgo.addEventListener('change', async () => {
    const depto = selectDepto.value;
    const riesgo = selectRiesgo.value;
    await cargarTablaDetalle(depto, riesgo);
  });
});

async function cargarResumen() {
  const res = await fetch('/api/predicciones/resumen');
  const data = await res.json();

  document.getElementById('kpiTotal').textContent = Number(data.total_predicho || 0).toLocaleString('es-PE');
  document.getElementById('kpiDeptos').textContent = Number(data.total_departamentos || 0).toLocaleString('es-PE');
  document.getElementById('kpiRiesgoAlto').textContent = Number(data.semanas_riesgo_alto || 0).toLocaleString('es-PE');
  document.getElementById('kpiPico').textContent = Number(data.pico_maximo_semanal || 0).toLocaleString('es-PE');
}

async function cargarTopDepartamentos() {
  const res = await fetch('/api/predicciones/top-departamentos');
  const lista = await res.json();

  // Llenar el selector de departamentos
  const selectDepto = document.getElementById('filtroDepto');
  lista.forEach(item => {
    const opt = document.createElement('option');
    opt.value = item.departamento;
    opt.textContent = `${item.departamento} (${Number(item.total_casos).toLocaleString('es-PE')} casos)`;
    selectDepto.appendChild(opt);
  });

  // Top 10 para gráfico de barras horizontales
  const top10 = lista.slice(0, 10);
  const ctx = document.getElementById('graficoTop').getContext('2d');

  if (chartTop) chartTop.destroy();
  chartTop = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: top10.map(d => d.departamento),
      datasets: [{
        label: 'Casos Proyectados 2026',
        data: top10.map(d => d.total_casos),
        backgroundColor: '#38bdf8',
        borderRadius: 6
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#94a3b8' }, grid: { color: '#334155' } },
        y: { ticks: { color: '#e2e8f0' }, grid: { display: false } }
      }
    }
  });
}

async function cargarCurvaSemanal(departamento) {
  const url = departamento
    ? `/api/predicciones/semanal?departamento=${encodeURIComponent(departamento)}`
    : '/api/predicciones/semanal';

  const res = await fetch(url);
  const datos = await res.json();

  const titulo = document.getElementById('tituloCurva');
  titulo.textContent = departamento
    ? `Curva Estacional Proyectada 2026 — ${departamento} (Semanas 1 - 52)`
    : 'Curva Estacional Proyectada 2026 — Nivel Nacional (Semanas 1 - 52)';

  const ctx = document.getElementById('graficoSemanal').getContext('2d');
  if (chartSemanal) chartSemanal.destroy();

  chartSemanal = new Chart(ctx, {
    type: 'line',
    data: {
      labels: datos.map(d => `Sem ${d.semana}`),
      datasets: [{
        label: 'Casos Predichos',
        data: datos.map(d => d.casos_predichos),
        borderColor: '#f87171',
        backgroundColor: 'rgba(248, 113, 113, 0.15)',
        borderWidth: 2,
        fill: true,
        tension: 0.3,
        pointRadius: 2
      }]
    },
    options: {
      responsive: true,
      plugins: { legend: { labels: { color: '#e2e8f0' } } },
      scales: {
        x: { ticks: { color: '#94a3b8', maxTicksLimit: 13 }, grid: { color: '#334155' } },
        y: { ticks: { color: '#94a3b8' }, grid: { color: '#334155' } }
      }
    }
  });
}

async function cargarTablaDetalle(departamento, riesgo) {
  const params = new URLSearchParams();
  if (departamento) params.append('departamento', departamento);
  if (riesgo) params.append('riesgo', riesgo);

  const res = await fetch(`/api/predicciones/detalle?${params.toString()}`);
  const filas = await res.json();

  const tbody = document.getElementById('tablaPredicciones');
  if (!filas.length) {
    tbody.innerHTML = '<tr><td colspan="5">No hay registros para el filtro seleccionado.</td></tr>';
    return;
  }

  tbody.innerHTML = filas.map(f => `
    <tr>
      <td><strong>${f.departamento}</strong></td>
      <td>${f.ano}</td>
      <td>Semana ${f.semana}</td>
      <td>${Number(f.casos_predichos).toLocaleString('es-PE')}</td>
      <td><span class="tag tag-${f.riesgo_proyectado}">${f.riesgo_proyectado}</span></td>
    </tr>
  `).join('');
}