require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Cargar datos en memoria al iniciar el servidor
const rawData = fs.readFileSync(path.join(__dirname, 'data', 'datos_dengue.json'), 'utf8');
const { resumen, predicciones } = JSON.parse(rawData);

// Precalcular serie anual 2000 - 2025
const serieMap = {};
resumen.forEach(r => {
  if (r.anio >= 2000 && r.anio <= 2025) {
    serieMap[r.anio] = (serieMap[r.anio] || 0) + Number(r.total_casos || 0);
  }
});
const serieAnual = Object.keys(serieMap)
  .map(anio => ({ anio: Number(anio), total_casos: serieMap[anio] }))
  .sort((a, b) => a.anio - b.anio);

// Endpoint principal con filtro dinámico de tiempo (2000 - 2025)
app.get('/api/dengue', (req, res) => {
  try {
    const desde = parseInt(req.query.desde) || 2000;
    const hasta = parseInt(req.query.hasta) || 2025;

    const filtrados = resumen.filter(r => r.anio >= desde && r.anio <= hasta);

    // Agrupar por distrito
    const distritosMap = {};
    // Agrupar por departamento
    const deptosMap = {};

    let totalGeneral = 0;

    filtrados.forEach(r => {
      const casos = Number(r.total_casos || 0);
      const conf = Number(r.confirmados || 0);
      const prob = Number(r.probables || 0);
      totalGeneral += casos;

      // Distritos
      const keyDist = `${r.ubigeo}-${r.departamento}-${r.provincia}-${r.distrito}`;
      if (!distritosMap[keyDist]) {
        distritosMap[keyDist] = {
          ubigeo: r.ubigeo,
          departamento: r.departamento,
          provincia: r.provincia,
          distrito: r.distrito,
          total_casos: 0,
          confirmados: 0,
          probables: 0
        };
      }
      distritosMap[keyDist].total_casos += casos;
      distritosMap[keyDist].confirmados += conf;
      distritosMap[keyDist].probables += prob;

      // Departamentos
      const dep = r.departamento;
      if (!deptosMap[dep]) {
        deptosMap[dep] = {
          departamento: dep,
          _distritosSet: new Set(),
          total_casos: 0,
          confirmados: 0,
          probables: 0
        };
      }
      deptosMap[dep]._distritosSet.add(r.distrito);
      deptosMap[dep].total_casos += casos;
      deptosMap[dep].confirmados += conf;
      deptosMap[dep].probables += prob;
    });

    const distritos = Object.values(distritosMap).sort((a, b) => b.total_casos - a.total_casos);

    const departamentos = Object.values(deptosMap)
      .map(d => ({
        departamento: d.departamento,
        distritos_afectados: d._distritosSet.size,
        total_casos: d.total_casos,
        confirmados: d.confirmados,
        probables: d.probables
      }))
      .sort((a, b) => b.total_casos - a.total_casos);

    res.json({
      rango: { desde, hasta },
      total_general: totalGeneral,
      total_distritos: distritos.length,
      departamentos,
      distritos,
      serie_anual: serieAnual
    });
  } catch (err) {
    console.error('Error en /api/dengue:', err.message);
    res.status(500).json({ error: 'Error al procesar datos', detalle: err.message });
  }
});

// Endpoint de predicciones 2026
app.get('/api/predicciones', (req, res) => {
  res.json(predicciones);
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor Epidemiológico activo en el puerto ${PORT}`);
});