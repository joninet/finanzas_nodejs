# Gastos

Gastos del hogar, compartidos entre las personas de la casa: cuentas con titular, tarjetas de crédito con cuotas, pagos de todos los meses (alquiler, luz, colegio, créditos) y quién pagó qué y de qué cuenta.

Node 24 + Express + SQLite (`node:sqlite`), frontend sin build (módulos ES).

## Cómo funciona

- **Hogares**: cada hogar ve solo lo suyo. Una persona puede estar en más de uno.
- **Registro solo por invitación**: links de un solo uso que vencen a los 7 días.
  - Un administrador del hogar genera un link para sumar gente a su hogar.
  - El administrador del sitio (la primera persona registrada) puede generar links para que alguien cree un hogar aparte.
- **Cuentas** (banco, billetera, efectivo) con titular. El saldo es el saldo inicial más los movimientos: nunca se pisa.
- **Pagos del mes**: salen de las plantillas de *Ajustes → Pagos de todos los meses*:
  - fijos;
  - créditos en cuotas, con cuota `n/total`;
  - el resumen de cada tarjeta.

  Al marcar uno como pagado se elige la cuenta y se descuenta de ahí. Desmarcarlo devuelve la plata.
- **Compras con tarjeta**: no tocan ninguna cuenta. Cada cuota cae en el resumen del mes que corresponde según el día de cierre, y lo que sale de la cuenta es el pago del resumen. Así nada se cuenta dos veces.
- **Queda** = ingresos del mes − pagos del mes − gastos del día.

Los montos se guardan en centavos (enteros).

## Desarrollo

```bash
npm install
npm run dev            # http://localhost:3000, base en ./data/gastos.db
npm run invitar        # imprime el link para crear el primer hogar
npm test
```

## Servidor de casa

```bash
./deploy.sh            # rsync a joninet@192.168.100.106:~/apps/gastos y docker compose up -d --build
```

- El contenedor `gastos` está en la red `web`.
- Dominio: https://gastos.kineapp.com.ar. El túnel de Cloudflare manda `*.kineapp.com.ar` a Nginx Proxy Manager, y ahí el proxy host 13 apunta a `http://gastos:3000`.
- Datos: `~/apps/gastos/data/gastos.db`. Todos los días se guarda un backup en `data/backups/` y se conservan los últimos 30.
- Link para crear un hogar nuevo:
  ```bash
  ssh joninet@192.168.100.106 'cd apps/gastos && docker compose exec app node scripts/invitar.js https://gastos.kineapp.com.ar'
  ```
