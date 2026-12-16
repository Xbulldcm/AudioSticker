// Aspecto del sticker: encuadre (zoom y posición), quitar un color de fondo, forma, borde y texto encima.
(() => {
  const S = (window.Sonistick = window.Sonistick || {});

  /*
    look = {
      fit: "contain" | "cover",
      zoom: 1..4,
      panX, panY: -1..1      (-1 = pegado a la izquierda/arriba, 1 = a la derecha/abajo)
      key: null | {r, g, b, tol: 0..1}   color de fondo a volver transparente
      shape: "square" | "rounded" | "circle" | "heart" | "star" | "bubble"
      radius: 0.04..0.5      redondeo de las esquinas con shape "rounded" (fracción del lado)
      border: null | {mode: "shape" | "figure", color, width: 0.01..0.06}
                             "shape" rodea la forma; "figure" sigue la silueta (útil con quitar fondo)
      top, bottom: texto, textColor, textSize: 0.08..0.25 (fracción del lado)
    }
  */
  S.defaultLook = () => ({
    fit: "contain", zoom: 1, panX: 0, panY: 0, key: null,
    shape: "square", radius: 0.18, border: null,
    top: "", bottom: "", textColor: "#ffffff", textSize: 0.14,
  });
  S.SHAPES = ["square", "rounded", "circle", "heart", "star", "bubble"];

  // Contorno de la forma dentro del cuadro (x, y, s).
  S.shapePath = function (shape, x, y, s, radius = 0.18) {
    const p = new Path2D();
    const X = (u) => x + u * s, Y = (v) => y + v * s;
    switch (shape) {
      case "rounded":
        p.roundRect(x, y, s, s, Math.max(0, Math.min(0.5, radius)) * s);
        break;
      case "circle":
        p.arc(X(0.5), Y(0.5), s / 2, 0, Math.PI * 2);
        break;
      case "heart": {
        // Corazón clásico (curva paramétrica), centrado y escalado para llenar el cuadro.
        const pts = [];
        for (let i = 0; i < 120; i++) {
          const t = (i / 120) * Math.PI * 2;
          pts.push([16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]);
        }
        const ys = pts.map((q) => q[1]), y0 = Math.min(...ys), h = Math.max(...ys) - y0;
        const k = s / Math.max(32, h), oy = (s - h * k) / 2;
        pts.forEach(([u, v], i) => {
          const px = x + s / 2 + u * k, py = y + oy + (v - y0) * k;
          if (i) p.lineTo(px, py); else p.moveTo(px, py);
        });
        p.closePath();
        break;
      }
      case "star": {
        // Estrella de 5 puntas con las puntas algo redondeadas.
        const cx = X(0.5), cy = Y(0.53), R = s * 0.5, r = R * 0.5, pts = [];
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r : R;
          pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
        }
        const k = 0.12;
        const mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        for (let i = 0; i < 10; i++) {
          const prev = pts[(i + 9) % 10], cur = pts[i], next = pts[(i + 1) % 10];
          const a = mid(cur, prev, k), b = mid(cur, next, k);
          if (i === 0) p.moveTo(a[0], a[1]); else p.lineTo(a[0], a[1]);
          p.quadraticCurveTo(cur[0], cur[1], b[0], b[1]);
        }
        p.closePath();
        break;
      }
      case "bubble":
        // Globo de diálogo con la cola abajo a la izquierda.
        p.roundRect(x, y, s, s * 0.82, s * 0.16);
        p.moveTo(X(0.48), Y(0.74));
        p.lineTo(X(0.1), Y(1));
        p.lineTo(X(0.22), Y(0.74));
        p.closePath();
        break;
      default:
        p.rect(x, y, s, s);
    }
    return p;
  };

  // Rectángulo donde se dibuja la fuente dentro del cuadrado.
  S.placeRect = function (sw, sh, side, look) {
    const base = look.fit === "cover" ? Math.max(side / sw, side / sh) : Math.min(side / sw, side / sh);
    const scale = base * (look.zoom || 1);
    const w = sw * scale, h = sh * scale;
    const x = ((side - w) / 2) * (1 + (look.panX || 0));
    const y = ((side - h) / 2) * (1 + (look.panY || 0));
    return { x, y, w, h };
  };

  function applyKey(ctx, side, key) {
    const img = ctx.getImageData(0, 0, side, side);
    const d = img.data;
    const max = 441.7; // distancia máxima en RGB
    const t0 = key.tol * max, t1 = t0 + 0.08 * max; // borde suave
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const dr = d[i] - key.r, dg = d[i + 1] - key.g, db = d[i + 2] - key.b;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist <= t0) d[i + 3] = 0;
      else if (dist < t1) d[i + 3] = Math.round((d[i + 3] * (dist - t0)) / (t1 - t0));
    }
    ctx.putImageData(img, 0, 0);
  }

  function wrapLines(ctx, text, maxW) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    for (const w of words) {
      const test = line ? line + " " + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawText(ctx, side, text, where, look) {
    if (!text || !text.trim()) return;
    let size = Math.round(side * (look.textSize || 0.14));
    const maxW = side * 0.92;
    let lines;
    // Achicar la letra hasta que quepan como mucho 3 líneas.
    for (;;) {
      ctx.font = `900 ${size}px Impact, "Arial Black", "Helvetica Neue", sans-serif`;
      lines = wrapLines(ctx, text.trim().toUpperCase(), maxW);
      const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
      if ((lines.length <= 3 && widest <= maxW) || size <= 12) break;
      size -= 2;
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(2, size * 0.16);
    ctx.strokeStyle = isLight(look.textColor) ? "#000" : "#fff";
    ctx.fillStyle = look.textColor || "#fff";
    const lh = size * 1.05;
    const pad = side * 0.04 + lh / 2;
    lines.forEach((l, i) => {
      const y = where === "top" ? pad + i * lh : side - pad - (lines.length - 1 - i) * lh;
      ctx.strokeText(l, side / 2, y);
      ctx.fillText(l, side / 2, y);
    });
  }

  function isLight(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "#ffffff");
    const n = m ? parseInt(m[1], 16) : 0xffffff;
    return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 140;
  }

  // Lienzos auxiliares reutilizables (uno por nombre y tamaño).
  const scratch = {};
  function layer(name, side) {
    let c = scratch[name];
    if (!c || c.canvas.width !== side) {
      c = new OffscreenCanvas(side, side).getContext("2d", { willReadFrequently: true });
      scratch[name] = c;
    }
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, side, side);
    return c;
  }

  // Pinta en ctx la máscara `mask` engrosada `w` px y teñida de `color`: es el borde que queda
  // por fuera de la máscara al dibujar el contenido encima.
  function drawDilated(ctx, mask, side, w, color) {
    const t = layer("tint", side);
    t.drawImage(mask, 0, 0);
    t.globalCompositeOperation = "source-in";
    t.fillStyle = color;
    t.fillRect(0, 0, side, side);
    const rings = w > 6 ? [w, w * 0.5] : [w];
    for (const r of rings) {
      const n = Math.max(16, Math.min(48, Math.ceil((2 * Math.PI * r) / 3)));
      for (let i = 0; i < n; i++) {
        const a = (i * 2 * Math.PI) / n;
        ctx.drawImage(t.canvas, r * Math.cos(a), r * Math.sin(a));
      }
    }
  }

  // Dibuja un cuadro completo con el aspecto elegido.
  S.drawFrame = function (ctx, src, sw, sh, side, look) {
    look = { ...S.defaultLook(), ...(look || {}) };
    ctx.clearRect(0, 0, side, side);
    const r = S.placeRect(sw, sh, side, look);
    const shaped = look.shape && look.shape !== "square";
    const bw = look.border ? Math.max(1, Math.round((look.border.width || 0.03) * side)) : 0;

    if (!shaped && !bw) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, r.x, r.y, r.w, r.h);
      if (look.key) applyKey(ctx, side, look.key);
    } else {
      // El contenido se arma a tamaño completo y, si hay borde, se achica un poco para que quepa.
      const c = layer("content", side);
      c.imageSmoothingQuality = "high";
      c.drawImage(src, r.x, r.y, r.w, r.h);
      if (look.key) applyKey(c, side, look.key);
      if (shaped) {
        c.globalCompositeOperation = "destination-in";
        c.fill(S.shapePath(look.shape, 0, 0, side, look.radius));
        c.globalCompositeOperation = "source-over";
      }
      const pad = bw ? bw + 1 : 0, inner = side - 2 * pad;
      if (bw) {
        const m = layer("mask", side);
        if (look.border.mode === "figure") m.drawImage(c.canvas, pad, pad, inner, inner);
        else { m.fillStyle = "#000"; m.fill(S.shapePath(look.shape, pad, pad, inner, look.radius)); }
        drawDilated(ctx, m.canvas, side, bw, look.border.color || "#ffffff");
      }
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(c.canvas, pad, pad, inner, inner);
    }
    drawText(ctx, side, look.top, "top", look);
    drawText(ctx, side, look.bottom, "bottom", look);
  };
})();
