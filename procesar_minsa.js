const fs = require('fs');
const readline = require('readline');
const mysql = require('mysql2');

console.log('1. Arrancando procesar_minsa.js...');

const db = mysql.createConnection({
  host: 'localhost',
  user: 'root',
  password: '985797878', 
  database: 'bigdata_riesgos',
  connectTimeout: 10000
});

function parsearLineaCsv(linea) {
  const campos = [];
  let actual = '';
  let entreComillas = false;

  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i];
    if (ch === '"') {
      if (entreComillas && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else {
        entreComillas = !entreComillas;
      }
    } else if (ch === ',' && !entreComillas) {
      campos.push(actual.trim());
      actual = '';
    } else {
      actual += ch;
    }
  }
  campos.push(actual.trim());
  return campos;
}

db.connect((err) => {
  if (err) {
    console.error('ERROR conectando a MySQL:', err.message);
    process.exit(1);
  }
  console.log('2. Conectado a MySQL OK. Leyendo CSV...');
  iniciarLectura();
});

async function iniciarLectura() {
  const rutaCsv = 'C:\\Temp\\datos_abiertos_vigilancia_dengue_2000_2025_0.csv';
  const mapaAgregado = new Map();

  const rl = readline.createInterface({
    input: fs.createReadStream(rutaCsv, { encoding: 'utf8' }),
    crlfDelay: Infinity
  });

  let numLinea = 0;
  let indices = {};

  for await (const linea of rl) {
    numLinea++;
    if (!linea.trim()) continue;

    const cols = parsearLineaCsv(linea);

  
    if (numLinea === 1) {
      cols.forEach((nombreCol, idx) => {
        indices[nombreCol.toLowerCase().trim()] = idx;
      });
      console.log('Encabezados detectados:', Object.keys(indices).join(', '));
      continue;
    }

    if (numLinea % 50000 === 0) {
      console.log(`Procesadas ${numLinea.toLocaleString()} líneas...`);
    }

    const getCol = (nombre) => {
      const idx = indices[nombre];
      return idx !== undefined ? (cols[idx] || '').replace(/\s+/g, ' ').trim() : '';
    };

    const departamento = getCol('departamento');
    const provincia = getCol('provincia');
    const distrito = getCol('distrito');
    const ubigeo = getCol('ubigeo');
    const enfermedad = getCol('enfermedad');
    const tipoDx = getCol('tipo_dx').toUpperCase();
    const ano = parseInt(getCol('ano'), 10);
    const semana = parseInt(getCol('semana'), 10);

    if (!distrito || isNaN(ano) || isNaN(semana)) continue;

    const clave = `${ubigeo}|${enfermedad}|${ano}|${semana}`;
    if (!mapaAgregado.has(clave)) {
      mapaAgregado.set(clave, {
        ubigeo, departamento, provincia, distrito, enfermedad, ano, semana,
        total_casos: 0, confirmados: 0, probables: 0
      });
    }

    const item = mapaAgregado.get(clave);
    item.total_casos += 1;
    if (tipoDx === 'C') item.confirmados += 1;
    if (tipoDx === 'P') item.probables += 1;
  }

  console.log(`3. Lectura terminada (${numLinea.toLocaleString()} líneas -> ${mapaAgregado.size.toLocaleString()} grupos). Guardando en MySQL...`);

  const valores = [];
  for (const item of mapaAgregado.values()) {
    let nivel_riesgo = 'Bajo';
    if (item.total_casos >= 50) nivel_riesgo = 'Alto';
    else if (item.total_casos >= 15) nivel_riesgo = 'Medio';

    valores.push([
      item.ubigeo, item.departamento, item.provincia, item.distrito,
      item.enfermedad, item.ano, item.semana,
      item.total_casos, item.confirmados, item.probables, nivel_riesgo
    ]);
  }

  const tamanoLote = 2000;
  const sql = `
    INSERT INTO resumen_dengue
    (ubigeo, departamento, provincia, distrito, enfermedad, ano, semana, total_casos, confirmados, probables, nivel_riesgo)
    VALUES ?
    ON DUPLICATE KEY UPDATE
      total_casos = VALUES(total_casos),
      confirmados = VALUES(confirmados),
      probables = VALUES(probables),
      nivel_riesgo = VALUES(nivel_riesgo)
  `;

  try {
    for (let i = 0; i < valores.length; i += tamanoLote) {
      const lote = valores.slice(i, i + tamanoLote);
      await db.promise().query(sql, [lote]);
    }
    console.log('4. ¡Listo! Datos guardados en MySQL.');
  } catch (err) {
    console.error('ERROR insertando en MySQL:', err.message);
  } finally {
    db.end();
  }
}