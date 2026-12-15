import mysql.connector
from collections import defaultdict

conn = mysql.connector.connect(
    host="localhost",
    user="root",
    password="985797878",  
    database="bigdata_riesgos"
)
cursor = conn.cursor()

print("1. Leyendo datos históricos desde MySQL...")
cursor.execute("""
    SELECT departamento, ano, semana, SUM(total_casos) AS casos
    FROM resumen_dengue
    WHERE departamento <> '' AND ano IS NOT NULL AND semana IS NOT NULL
    GROUP BY departamento, ano, semana
""")
filas = cursor.fetchall()
datos_depto = defaultdict(list)
for depto, ano, semana, casos in filas:
    datos_depto[depto].append((int(ano), int(semana), float(casos)))

print(f"2. Entrenando modelo predictivo estacional para {len(datos_depto)} departamentos...")

predicciones = []

for depto, registros in datos_depto.items():
    
    por_anio = defaultdict(float)
    for ano, sem, casos in registros:
        if ano >= 2015:
            por_anio[ano] += casos

    anios = sorted(por_anio.keys())
    if len(anios) >= 2:
        n = len(anios)
        sum_x = sum(anios)
        sum_y = sum(por_anio[a] for a in anios)
        sum_xy = sum(a * por_anio[a] for a in anios)
        sum_x2 = sum(a * a for a in anios)

        denom = (n * sum_x2 - sum_x ** 2)
        m = (n * sum_xy - sum_x * sum_y) / denom if denom != 0 else 0
        b = (sum_y - m * sum_x) / n
        total_2026_estimado = max(0.0, m * 2026 + b)
    else:
        total_2026_estimado = sum(por_anio.values()) / max(1, len(anios))

    por_semana = defaultdict(float)
    total_historico = 0.0
    for ano, sem, casos in registros:
        if 1 <= sem <= 52:
            por_semana[sem] += casos
            total_historico += casos

    for sem in range(1, 53):
        peso_semanal = (por_semana[sem] / total_historico) if total_historico > 0 else (1.0 / 52.0)
        casos_pred = int(round(total_2026_estimado * peso_semanal))

        if casos_pred >= 150:
            riesgo = "Alto"
        elif casos_pred >= 40:
            riesgo = "Medio"
        else:
            riesgo = "Bajo"

        predicciones.append((depto, 2026, sem, casos_pred, riesgo))

cursor.execute("""
CREATE TABLE IF NOT EXISTS predicciones_dengue (
    id INT AUTO_INCREMENT PRIMARY KEY,
    departamento VARCHAR(100),
    ano INT,
    semana INT,
    casos_predichos INT,
    riesgo_proyectado VARCHAR(20)
)
""")
cursor.execute("TRUNCATE TABLE predicciones_dengue")

cursor.executemany("""
INSERT INTO predicciones_dengue (departamento, ano, semana, casos_predichos, riesgo_proyectado)
VALUES (%s, %s, %s, %s, %s)
""", predicciones)
conn.commit()

print(f"3. ¡Listo! Se guardaron {len(predicciones)} predicciones semanales para 2026 en MySQL.")
cursor.close()
conn.close()