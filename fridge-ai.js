(() => {
  let model = null;
  let running = false;

  const products = {
    "banana": "Бананы",
    "apple": "Яблоки",
    "orange": "Апельсины",
    "broccoli": "Брокколи",
    "carrot": "Морковь",
    "sandwich": "Бутерброд",
    "pizza": "Пицца",
    "cake": "Торт",
    "donut": "Пончики",
    "hot dog": "Хот-дог"
  };

  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const script =
        document.createElement("script");

      script.src = url;
      script.onload = resolve;

      script.onerror = () => {
        script.remove();
        reject(new Error(
          "Не удалось загрузить модель"
        ));
      };

      document.head.appendChild(script);
    });
  }

  async function loadModel() {
    if (model) return model;

    if (!window.tf) {
      await loadScript(
        "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js"
      );
    }

    if (!window.cocoSsd) {
      await loadScript(
        "https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js"
      );
    }

    model = await cocoSsd.load({
      base: "lite_mobilenet_v2"
    });

    return model;
  }

  window.BratikFridgeAI = {
    async scan(file, progress = () => {}) {
      if (!file ||
          !file.type.startsWith("image/")) {
        throw new Error(
          "Выберите фотографию"
        );
      }

      if (running) {
        throw new Error(
          "Распознавание уже выполняется"
        );
      }

      running = true;
      const url = URL.createObjectURL(file);

      try {
        progress("Загрузка модели...");

        const detector = await loadModel();

        const img = new Image();

        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = url;
        });

        progress("Ищем продукты...");

        const predictions =
          await detector.detect(img, 50, 0.45);

        const found = new Map();

        for (const p of predictions) {
          const name = products[p.class];

          if (!name) continue;

          if (!found.has(name)) {
            found.set(name, {
              name,
              detected: 0,
              quantity: null,
              unit: "шт",
              confidence: 0,
              needsReview: true
            });
          }

          const item = found.get(name);

          item.detected += 1;

          item.confidence = Math.max(
            item.confidence,
            Math.round(p.score * 100)
          );
        }

        progress(
          "Проверьте найденные продукты"
        );

        return [...found.values()];

      } finally {
        URL.revokeObjectURL(url);
        running = false;
      }
    }
  };

  console.log("Братик 7.0: распознавание холодильника готово");
})();
