// Café Quetzal — pago con tarjeta (Stripe Checkout, monto exacto del carrito).
// La clave secreta vive SOLO en la variable de entorno STRIPE_SECRET_KEY de
// Netlify; nunca va en el código ni llega al navegador.
// El servidor NO confía en precios del cliente: catálogo fijo aquí abajo.

const CATALOGO = {
  "250":  { label: "250 g", grams: 250,  price: 185 },
  "500":  { label: "500 g", grams: 500,  price: 290 },
  "1000": { label: "1 kg",  grams: 1000, price: 549 },
  "2000": { label: "2 kg",  grams: 2000, price: 1080 },
};
const ENVIO = { tierra: 167, aire: 200 };
const ENVIO_GRATIS_DESDE_GRAMOS = 2000;

function json(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

// Valida el carrito y calcula totales con precios del servidor.
// Devuelve { lineas, gramos, subtotal, envio, envioMetodo, total } o { error }.
export function calcularPedido(body) {
  const items = body && Array.isArray(body.items) ? body.items : null;
  if (!items || !items.length) return { error: "Tu pedido está vacío." };
  const metodo = body.envio === "aire" ? "aire" : "tierra";
  const porId = {};
  for (const it of items) {
    const id = String(it && it.id != null ? it.id : "");
    const qty = Number(it && it.qty);
    if (!CATALOGO[id]) return { error: "Hay una presentación que no reconocemos en tu pedido." };
    if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
      return { error: "La cantidad de cada presentación debe ser entre 1 y 50." };
    }
    porId[id] = (porId[id] || 0) + qty;
    if (porId[id] > 50) return { error: "La cantidad de cada presentación debe ser entre 1 y 50." };
  }
  const lineas = Object.keys(porId).sort((a, b) => Number(a) - Number(b)).map((id) => ({
    id, qty: porId[id], ...CATALOGO[id],
  }));
  const gramos = lineas.reduce((s, l) => s + l.grams * l.qty, 0);
  const subtotal = lineas.reduce((s, l) => s + l.price * l.qty, 0);
  const envio = gramos >= ENVIO_GRATIS_DESDE_GRAMOS ? 0 : ENVIO[metodo];
  return {
    lineas, gramos, subtotal, envio,
    envioMetodo: envio === 0 ? "gratis" : metodo,
    total: subtotal + envio,
  };
}

function origenSeguro(req) {
  const base = process.env.PUBLIC_BASE_URL;
  if (base) {
    try { return new URL(base).origin; } catch { /* sigue con el origen de la petición */ }
  }
  const origin = req.headers.get("origin");
  if (origin) {
    try { return new URL(origin).origin; } catch { /* sigue */ }
  }
  return new URL(req.url).origin;
}

export default async function handler(req) {
  if (req.method !== "POST") return json(405, { error: "Método no permitido." });
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    return json(503, { error: "El pago con tarjeta aún no está activado. Puedes cerrar tu pedido por WhatsApp." });
  }
  let body;
  try { body = await req.json(); } catch { return json(400, { error: "No pudimos leer tu pedido." }); }
  const pedido = calcularPedido(body);
  if (pedido.error) return json(400, { error: pedido.error });

  const origen = origenSeguro(req);
  const params = new URLSearchParams();
  params.set("mode", "payment");
  params.set("success_url", `${origen}/?pago=ok`);
  params.set("cancel_url", `${origen}/?pago=cancelado`);
  params.set("locale", "es");
  pedido.lineas.forEach((l, i) => {
    params.set(`line_items[${i}][quantity]`, String(l.qty));
    params.set(`line_items[${i}][price_data][currency]`, "mxn");
    params.set(`line_items[${i}][price_data][unit_amount]`, String(l.price * 100));
    params.set(`line_items[${i}][price_data][product_data][name]`, `Café Quetzal — ${l.label}`);
  });
  if (pedido.envio > 0) {
    const i = pedido.lineas.length;
    params.set(`line_items[${i}][quantity]`, "1");
    params.set(`line_items[${i}][price_data][currency]`, "mxn");
    params.set(`line_items[${i}][price_data][unit_amount]`, String(pedido.envio * 100));
    params.set(`line_items[${i}][price_data][product_data][name]`,
      pedido.envioMetodo === "aire" ? "Envío por aire" : "Envío por tierra");
  }
  const resumen = pedido.lineas.map((l) => `${l.qty} × ${l.label}`).join(", ")
    + ` · envío ${pedido.envioMetodo} · total $${pedido.total} MXN`;
  params.set("metadata[pedido]", resumen.slice(0, 500));
  params.set("metadata[origen]", "cafe-quetzal-web");
  // Datos de contacto/envío que Stripe recoge en su pantalla segura.
  params.set("phone_number_collection[enabled]", "true");
  params.set("shipping_address_collection[allowed_countries][0]", "MX");

  let res;
  try {
    res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });
  } catch {
    return json(502, { error: "No pudimos conectar con el pago con tarjeta. Inténtalo de nuevo o cierra tu pedido por WhatsApp." });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.url) {
    return json(502, { error: "Stripe no pudo crear el pago. Inténtalo de nuevo o cierra tu pedido por WhatsApp." });
  }
  return json(200, { url: data.url, total: pedido.total });
}
