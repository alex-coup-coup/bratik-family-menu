(() => {
  let worker = null;
  let running = false;
  let progress = () => {};

  const num = v =>
    Number(String(v).replace(",", "."));

  function category(name) {
    const n = name.toLowerCase();

    if (/пельмен|хинкал|бульмен|заморож/.test(n))
      return "Заморозка";

    if (/сыр|молок|творог|кефир|сметан|сиртаки/.test(n))
      return "Молочные продукты";

    if (/колбас|куриц|говядин|свинин|фарш/.test(n))
      return "Мясо";

    if (/лимон|огур|томат|картоф|морков|салат|яблок|банан/.test(n))
      return "Овощи и фрукты";

    if (/хлеб|батон|булоч/.test(n))
      return "Хлеб";

    if (/чай|кофе|сок|напиток/.test(n))
      return "Напитки";

    if (/рыба|лосос|минтай|треск/.test(n))
      return "Рыба";

    return "Бакалея";
  }

  function extractQuantity(name, packs) {
    let quantity = null;
    let unit = null;
    let assumed = false;

    const tea = name.match(
      /(\d+)\s*пакетик[а-яё]*\s*[xх×*]\s*(\d+(?:[.,]\d+)?)\s*г/i
    );

    const weight = name.match(
      /(\d+(?:[.,]\d+)?)\s*(кг|мл|гр|г|л|шт)(?![а-яё])/i
    );

    const weighted = name.match(
      /вес\s*\((\d+(?:[.,]\d+)?)\)/i
    );

    if (tea) {
      quantity = num(tea[1]) * num(tea[2]);
      unit = "г";
    } else if (weight) {
      quantity = num(weight[1]);
      unit = weight[2].toLowerCase();
    } else if (weighted) {
      quantity = num(weighted[1]);
      unit = "кг";
      assumed = true;
    }

    if (quantity === null) {
      return {
        quantity: null,
        unit: null,
        assumed: false
      };
    }

    quantity *= packs;

    if (unit === "кг") {
      quantity *= 1000;
      unit = "г";
    }

    if (unit === "л") {
      quantity *= 1000;
      unit = "мл";
    }

    if (unit === "гр") unit = "г";

    return {
      quantity: Math.round(quantity * 100) / 100,
      unit,
      assumed
    };
  }

  function parseReceipt(text) {
    const lines = text.split(/\r?\n/);
    const blocks = [];
    let current = null;
    let total = null;

    for (const raw of lines) {
      const line = raw.trim();

      if (!line) continue;

      const sum = line.match(
        /^(?:итого?|к\s+оплате)\s*[:=]?\s*(\d[\d \u00a0]*[.,]\d{2})/i
      );

      if (sum) {
        total = num(sum[1].replace(/\s/g,""));
        current = null;
        continue;
      }

      const start = line.match(
        /^(\d{1,3})[.)]\s+(.+)$/
      );

      if (start) {
        current = {
          lines: [start[2]]
        };

        blocks.push(current);
        continue;
      }

      const simple = line.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*[xх×*]\s*(\d+[.,]\d{2})\s*=\s*(\d+[.,]\d{2})\s*$/i);
      if (simple) {
        blocks.push({ lines:[simple[1]], packs:num(simple[2]), price:num(simple[4]) });
        current = null;
        continue;
      }

      if (!current) continue;

      if (/^(агент|ateht|arent|агeнт|инн|признак|ндс|hac|hic|безналич|№)/i.test(line)) {
        current = null;
        continue;
      }

      current.lines.push(line);
    }

    const items = [];

    for (const block of blocks) {
      const first = block.lines[0];

      const columns = first.match(
        /(\d+[.,]\d{2})\s+(\d+(?:[.,]\d+)?)\s+(?:НДС|HAC|HIC|HDC|HДC|НДC)\s+(\d+[.,]\d{2})\s*$/i
      );

      if (!columns && block.packs === undefined) continue;

      const packs = block.packs ?? num(columns[2]);
      const price = block.price ?? num(columns[3]);

      const name = [
        columns ? first.slice(0, columns.index) : first,
        ...block.lines.slice(1)
      ]
        .join(" ")
        .replace(/\d+\s*%/g, "")
        .replace(/\s+/g, " ")
        .trim();

      const amount =
        extractQuantity(name, packs);

      items.push({
        name,
        quantity: amount.quantity,
        unit: amount.unit,
        assumed: amount.assumed,
        packs,
        price,
        category: category(name),
        needsReview: true
      });
    }

    const calculatedTotal = Math.round(
      items.reduce((s, i) => s + i.price, 0)
      * 100
    ) / 100;

    return {
      items,
      total,
      calculatedTotal,
      difference: total === null
        ? null
        : Math.round(
            (total - calculatedTotal) * 100
          ) / 100,
      rawText: text
    };
  }

  async function loadLibrary() {
    if (window.Tesseract) return;

    await new Promise((resolve, reject) => {
      const script =
        document.createElement("script");

      script.src =
        "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

      script.onload = resolve;

      script.onerror = () => {
        script.remove();
        reject(new Error(
          "Не удалось загрузить сканер"
        ));
      };

      document.head.appendChild(script);
    });
  }

  window.BratikScanner = {
    parseReceipt,

    async scan(file, onProgress = () => {}) {
      if (!file ||
          !file.type.startsWith("image/")) {
        throw new Error(
          "Выберите фотографию чека"
        );
      }

      if (running) {
        throw new Error(
          "Распознавание уже выполняется"
        );
      }

      running = true;
      progress = onProgress;

      try {
        progress("Загрузка сканера...");

        await loadLibrary();

        if (!worker) {
          worker = await Tesseract.createWorker(
            "rus+eng",
            1,
            {
              logger: m => {
                if (m.status ===
                    "recognizing text") {
                  progress(
                    "Распознавание: " +
                    Math.round(
                      m.progress * 100
                    ) + "%"
                  );
                }
              }
            }
          );
        }

        const result =
          await worker.recognize(file);

        progress("Обработка товаров...");

        return parseReceipt(
          result.data.text
        );

      } finally {
        running = false;
      }
    }
  };

  console.log("Братик 7.0: сканер чеков готов");
})();
