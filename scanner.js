(() => {
  let worker = null;
  let loading = null;
  let running = false;
  let progress = () => {};

  async function loadLibrary() {
    if (window.Tesseract) return;

    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement("script");

        script.src =
          "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

        script.onload = resolve;

        script.onerror = () => {
          loading = null;
          script.remove();
          reject(new Error("Не удалось загрузить сканер"));
        };

        document.head.appendChild(script);
      });
    }

    await loading;
  }

  function number(value) {
    return Number(String(value).replace(",", "."));
  }

  function category(name) {
    const n = name.toLowerCase();

    if (/пельмен|хинкал|заморож|бульмен/.test(n))
      return "Заморозка";

    if (/молок|сыр|творог|кефир|сметан|йогурт|сливки|сиртаки/.test(n))
      return "Молочные продукты";

    if (/куриц|говядин|свинин|колбас|фарш|сосиск|индейк/.test(n))
      return "Мясо";

    if (/картоф|морков|огур|томат|яблок|банан|лимон|лук|салат|капуст/.test(n))
      return "Овощи и фрукты";

    if (/хлеб|батон|булоч/.test(n))
      return "Хлеб";

    if (/рыба|лосос|треск|минтай|скумбр/.test(n))
      return "Рыба";

    if (/чай|кофе|сок|напиток|вода/.test(n))
      return "Напитки";

    if (/соус|кетчуп|майонез/.test(n))
      return "Соусы";

    if (/шоколад|конфет|печенье/.test(n))
      return "Сладости";

    return "Бакалея";
  }

  function extractQuantity(text) {
    const value = text
      .toLowerCase()
      .replace(/×/g, "x")
      .replace(/х/g, "x");

    const matches = [...value.matchAll(
      /(\d+(?:[.,]\d+)?)\s*(кг|мл|гр|г|л|шт|kg|ml|g|l)(?![а-яёa-z])/gi
    )];

    if (matches.length !== 1) {
      return {
        quantity: null,
        unit: null,
        needsReview: true
      };
    }

    const match = matches[0];

    let quantity = number(match[1]);
    let unit = match[2].toLowerCase();

    const tail = value.slice(
      match.index + match[0].length
    );

    const head = value.slice(0, match.index);

    const after = tail.match(
      /^\s*[*x]\s*(\d+)(?![\d.,])/
    );

    const before = head.match(
      /(\d+)\s*[*x]\s*$/
    );

    if (after && before) {
      return {
        quantity: null,
        unit: null,
        needsReview: true
      };
    }

    if (after) quantity *= number(after[1]);
    if (before) quantity *= number(before[1]);

    if (unit === "кг" || unit === "kg") {
      quantity *= 1000;
      unit = "г";
    }

    if (unit === "л" || unit === "l") {
      quantity *= 1000;
      unit = "мл";
    }

    if (unit === "g" || unit === "гр")
      unit = "г";

    if (unit === "ml")
      unit = "мл";

    if (!Number.isFinite(quantity) ||
        quantity <= 0) {
      return {
        quantity: null,
        unit: null,
        needsReview: true
      };
    }

    return {
      quantity: Math.round(quantity * 100) / 100,
      unit,
      needsReview: true
    };
  }

  function parseReceipt(text) {
    const lines = text.split(/\r?\n/);

    const items = [];
    let total = null;

    for (const raw of lines) {
      const line = raw.trim();

      if (!line) continue;

      const price = line.match(
        /(\d+[.,]\d{2})\s*(?:₽|руб\.?)?$/i
      );

      if (/^(итого|итог|к оплате|сумма чека)/i.test(line)) {
        if (price) total = number(price[1]);
        continue;
      }

      if (/^(ндс|кассир|наличными|безналичными|инн|фискальн|сдача|скидка|оплата)/i.test(line))
        continue;

      if (!price) continue;

      const name = line
        .slice(0, price.index)
        .trim()
        .replace(/^\d+[.)]\s*/, "");

      if (!/[а-яёa-z]/i.test(name)) continue;

      const amount = extractQuantity(name);

      items.push({
        name,
        quantity: amount.quantity,
        unit: amount.unit,
        price: number(price[1]),
        category: category(name),
        needsReview: true
      });
    }

    const calculatedTotal = Math.round(
      items.reduce((sum, item) =>
        sum + item.price, 0
      ) * 100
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

  window.BratikScanner = {
    parseReceipt,

    async scan(file, onProgress = () => {}) {
      if (!file || !file.type.startsWith("image/")) {
        throw new Error("Выберите фотографию чека");
      }

      if (running) {
        throw new Error("Распознавание уже выполняется");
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
              logger: message => {
                if (message.status === "recognizing text") {
                  progress(
                    "Распознавание: " +
                    Math.round(message.progress * 100) +
                    "%"
                  );
                }
              }
            }
          );
        }

        const result = await worker.recognize(file);

        progress("Проверяем вес и количество...");

        return parseReceipt(result.data.text);

      } finally {
        running = false;
      }
    }
  };

  console.log("Братик 6.5: сканер готов");
})();
