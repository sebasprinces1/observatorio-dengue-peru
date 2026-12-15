import os
import re
import subprocess
import pandas as pd
import mysql.connector

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

DB_CONFIG = {
    "host": "localhost",
    "user": "root",
    "password": "985797878"
}
DB_NAME = "bigdata_riesgos"

def detectar_puerto_powerbi():
    ps = "Get-Process msmdsrv -ErrorAction SilentlyContinue | ForEach-Object { $p = $_.Id; netstat -ano | Select-String ('127.0.0.1:(\\d+).*LISTENING\\s+' + $p + '$') }"
    res = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, errors="ignore")
    match = re.search(r"127\.0\.0\.1:(\d+)", res.stdout or "")
    return match.group(1) if match else None

def ejecutar_dax_a_csv(puerto, query, ruta_csv):
    local_lib = os.path.join(BASE_DIR, "adomd_lib")
    query_ps = query.replace("$", "`$")
    ps_script = f"""
    $ErrorActionPreference = 'Stop'
    try {{
        $dll = Get-ChildItem -Path "{local_lib}" -Filter "Microsoft.AnalysisServices.AdomdClient.dll" -Recurse -ErrorAction SilentlyContinue | Where-Object {{ $_.FullName -like "*net4*" }} | Select-Object -First 1 -ExpandProperty FullName
        if (-not $dll) {{
            $dll = Get-ChildItem -Path "{local_lib}" -Filter "Microsoft.AnalysisServices.AdomdClient.dll" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
        }}

        [System.Reflection.Assembly]::LoadFrom($dll) | Out-Null

        $conn = New-Object Microsoft.AnalysisServices.AdomdClient.AdomdConnection("Data Source=localhost:{puerto};")
        $conn.Open()
        $cmd = $conn.CreateCommand()
        $cmd.CommandText = @"
{query_ps}
"@
        $reader = $cmd.ExecuteReader()
        $writer = New-Object System.IO.StreamWriter("{ruta_csv}", $false, [System.Text.Encoding]::UTF8)

        $headers = @()
        for ($i = 0; $i -lt $reader.FieldCount; $i++) {{
            $col = ($reader.GetName($i) -replace '^.*\\[|\\]$', '').ToLower().Trim()
            $headers += $col
        }}
        $writer.WriteLine(($headers -join ","))

        $count = 0
        while ($reader.Read()) {{
            $vals = @()
            for ($i = 0; $i -lt $reader.FieldCount; $i++) {{
                $v = $reader.GetValue($i)
                if ($v -is [DBNull] -or $null -eq $v) {{
                    $vals += ""
                }} else {{
                    $s = $v.ToString().Replace('"', '""')
                    $vals += "`"$s`""
                }}
            }}
            $writer.WriteLine(($vals -join ","))
            $count++
        }}
        $writer.Close()
        $conn.Close()
        Write-Output "OK:$count"
    }} catch {{
        Write-Output ("ERR: " + $_.Exception.Message)
    }}
    """
    res = subprocess.check_output(["powershell", "-NoProfile", "-Command", ps_script], text=True, errors="ignore").strip()
    if not res.startswith("OK:"):
        print(f"⚠️ Aviso: {res}")
        return None
    return pd.read_csv(ruta_csv).fillna(0)

def sincronizar():
    print("🔍 Buscando Power BI Desktop abierto...")
    puerto = detectar_puerto_powerbi()
    if not puerto:
        print("⚠️ Abre tu archivo DASHBOARDdengue2.pbix en Power BI Desktop y vuelve a intentar.")
        return

    print(f"✅ Conectado a Power BI Desktop (puerto {puerto})")

    conn = mysql.connector.connect(**DB_CONFIG)
    cursor = conn.cursor()
    cursor.execute(f"CREATE DATABASE IF NOT EXISTS {DB_NAME} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;")
    cursor.execute(f"USE {DB_NAME};")

    t_res = "'bigdata_riesgos resumen_dengue'"
    dax_resumen = f"""
    EVALUATE
    SUMMARIZECOLUMNS(
        {t_res}[ano],
        {t_res}[ubigeo],
        {t_res}[departamento],
        {t_res}[provincia],
        {t_res}[distrito],
        "total_casos", SUM({t_res}[total_casos]),
        "confirmados", SUM({t_res}[confirmados]),
        "probables", SUM({t_res}[probables])
    )
    """

    csv_resumen = os.path.join(BASE_DIR, "_temp_resumen.csv")
    print("📥 Extrayendo histórico 2000–2025 por año ('ano') y distrito...")
    df_res = ejecutar_dax_a_csv(puerto, dax_resumen, csv_resumen)

    if df_res is not None and not df_res.empty:
        cursor.execute("DROP TABLE IF EXISTS resumen_dengue;")
        cursor.execute("""
            CREATE TABLE resumen_dengue (
                id INT AUTO_INCREMENT PRIMARY KEY,
                anio INT,
                ubigeo VARCHAR(20),
                departamento VARCHAR(100),
                provincia VARCHAR(100),
                distrito VARCHAR(100),
                total_casos INT DEFAULT 0,
                confirmados INT DEFAULT 0,
                probables INT DEFAULT 0,
                INDEX idx_anio (anio),
                INDEX idx_depto (departamento)
            );
        """)
        datos = []
        for _, r in df_res.iterrows():
            anio_val = int(float(r.get("ano", 0)))
            if anio_val < 2000:
                continue
            datos.append((
                anio_val,
                str(r.get("ubigeo", "000000")),
                str(r.get("departamento", "")).strip().upper(),
                str(r.get("provincia", "")).strip().upper(),
                str(r.get("distrito", "")).strip().upper(),
                int(float(r.get("total_casos", 0))),
                int(float(r.get("confirmados", 0))),
                int(float(r.get("probables", 0)))
            ))
        cursor.executemany("""
            INSERT INTO resumen_dengue (anio, ubigeo, departamento, provincia, distrito, total_casos, confirmados, probables)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """, datos)
        anios_unicos = sorted(set(d[0] for d in datos))
        print(f"   🗺️ {len(datos)} registros sincronizados. Años cargados: {min(anios_unicos)} al {max(anios_unicos)} ({len(anios_unicos)} años).")

    if os.path.exists(csv_resumen):
        os.remove(csv_resumen)

    csv_pred = os.path.join(BASE_DIR, "_temp_predicciones.csv")
    print("📥 Extrayendo 'bigdata_riesgos predicciones_dengue'...")
    df_pred = ejecutar_dax_a_csv(puerto, "EVALUATE 'bigdata_riesgos predicciones_dengue'", csv_pred)

    if df_pred is not None and not df_pred.empty:
        cursor.execute("DROP TABLE IF EXISTS predicciones_dengue;")
        cursor.execute("""
            CREATE TABLE predicciones_dengue (
                id INT AUTO_INCREMENT PRIMARY KEY,
                departamento VARCHAR(100),
                semana INT,
                casos_predichos INT DEFAULT 0,
                riesgo_proyectado VARCHAR(30)
            );
        """)
        datos_p = [
            (
                str(r.get("departamento", "")).strip().upper(),
                int(float(r.get("semana", 1))),
                int(float(r.get("casos_predichos", r.get("casos", 0)))),
                str(r.get("riesgo_proyectado", "Medio")).strip()
            )
            for _, r in df_pred.iterrows()
        ]
        cursor.executemany("""
            INSERT INTO predicciones_dengue (departamento, semana, casos_predichos, riesgo_proyectado)
            VALUES (%s, %s, %s, %s)
        """, datos_p)
        print(f"   📈 {len(datos_p)} registros predictivos 2026 sincronizados hacia MySQL.")

    if os.path.exists(csv_pred):
        os.remove(csv_pred)

    conn.commit()
    cursor.close()
    conn.close()
    print("\n🎉 ¡Listo! Ahora recarga tu página web (F5) y dale a Animar 2000–2025.")

if __name__ == "__main__":
    sincronizar()