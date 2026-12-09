(() => {
  let worker = null;
  let loading = null;
  let running = false;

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

  function category(name) {
    const n = name.toLowerCase();

    if (/молок|сыр|творог|кефир|сметан|йогурт/.test(n))
      return "Молочные продукты";

    if (/пельмен|хинкал|заморож|бульмен/.test(n))
      return "Заморозка";

    if (/куриц|говядин|свинин|колбас|фарш|сосиск/.test(n))
      return "Мясные продукты";

    if (/картоф|морков|огур|томат|яблок|банан|лимон|лук/.test(n))
      return "Овощи и фрукты";

    if (/хлеб|батон|булоч/.test(n))
      return "Хлеб и выпечка";

    if (/рыба|лосос|треск|минтай/.test(n))
      return "Рыба";

    if (/чай|кофе|сок|напиток|вода/.test(n))
      return "Напитки";

    return "Бакалея";
  }

  function parseReceipt(text) {
    const lines = text.split(/\r?\n/);
    const items = [];
    let total = null;

    for (const raw of lines) {
      const line = raw.trim();

      if (!line) continue;

      const price = line.match(
        /(\d+(?:[.,]\d{2}))\s*(?:₽|руб\.?)?$/i
      );

      if (/^(итого|итог|к оплате|сумма чека)/i.test(line)) {
        if (price) {
          total = Number(price[1].replace(",", "."));
        }
        continue;
      }

      if (/ндс|кассир|наличными|безналичными|инн|фискальн|сдача/i.test(line))
        continue;

      if (!price) continue;

      const name = line
        .slice(0, price.index)
        .trim();

      if (!/[а-яёa-z]/i.test(name)) continue;

      items.push({
        name,
        quantity: null,
        unit: null,
        price: Number(price[1].replace(",", ".")),
        category: category(name),
        needsReview: true
      });
    }

    return {
      items,
      total,
      rawText: text
    };
  }

  window.BratikScanner = {
    async scan(file, onProgress = () => {}) {
      if (!file || !file.type.startsWith("image/")) {
        throw new Error("Выберите фотографию чека");
      }

      if (running) {
        throw new Error("Распознавание уже выполняется");
      }

      running = true;

      try {
        onProgress("Загрузка сканера...");

        await loadLibrary();

        if (!worker) {
          worker = await Tesseract.createWorker(
            "rus+eng",
            1,
            {
              logger: m => {
                if (m.status === "recognizing text") {
                  onProgress(
                    "Распознавание: " +
                    Math.round(m.progress * 100) +
                    "%"
                  );
                }
              }
            }
          );
        }

        const result = await worker.recognize(file);

        onProgress("Проверьте распознанные данные");

        return parseReceipt(result.data.text);

      } finally {
        running = false;
      }
    }
  };

  console.log("Братик: бесплатный сканер готов");
})();
