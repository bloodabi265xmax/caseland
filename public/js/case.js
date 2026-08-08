document.addEventListener("DOMContentLoaded", () => {
  const openButton =
    document.getElementById("openCaseButton");

  const openAgainButton =
    document.getElementById("openAgainButton");

  const rouletteTrack =
    document.getElementById("rouletteTrack");

  const rouletteOverlay =
    document.getElementById("rouletteOverlay");

  const resultBox =
    document.getElementById("resultBox");

  const resultImage =
    document.getElementById("resultImage");

  const resultImageContainer =
    document.getElementById("resultImageContainer");

  const resultRarityFallback =
    document.getElementById("resultRarityFallback");

  const resultRarity =
    document.getElementById("resultRarity");

  const resultName =
    document.getElementById("resultName");

  const resultValue =
    document.getElementById("resultValue");

  const caseMessage =
    document.getElementById("caseMessage");

  const headerBalance =
    document.getElementById("headerBalance");

  const caseItemsData =
    document.getElementById("caseItemsData");

  let caseItems = [];
  let isOpening = false;

  try {
    if (caseItemsData?.textContent.trim()) {
      caseItems = JSON.parse(
        caseItemsData.textContent
      );
    }
  } catch (error) {
    console.error(
      "Kasa ürünleri okunamadı:",
      error
    );
  }

  if (!Array.isArray(caseItems)) {
    caseItems = [];
  }

  function formatCoin(value) {
    return Number(value).toLocaleString(
      "tr-TR"
    );
  }

  function getRarityClass(rarity) {
    return String(rarity || "Mavi")
      .toLocaleLowerCase("tr-TR")
      .replaceAll("ı", "i")
      .replaceAll("ş", "s")
      .replaceAll("ğ", "g")
      .replaceAll("ü", "u")
      .replaceAll("ö", "o")
      .replaceAll("ç", "c");
  }

  function escapeHtml(value) {
    return String(value || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function createRouletteItem(item) {
    const rarityClass =
      getRarityClass(item.rarity);

    const element =
      document.createElement("div");

    element.className =
      `roulette-item rarity-border-${rarityClass}`;

    const imageContent = item.image
      ? `
        <img
          src="${escapeHtml(item.image)}"
          alt="${escapeHtml(item.name)}"
        >
      `
      : `
        <span>${escapeHtml(item.rarity)}</span>
      `;

    element.innerHTML = `
      <div
        class="roulette-item-image rarity-background-${rarityClass}"
      >
        ${imageContent}
      </div>

      <div class="roulette-item-info">
        <small>${escapeHtml(item.rarity)}</small>
        <strong>${escapeHtml(item.name)}</strong>
      </div>
    `;

    return element;
  }

  function createRandomTrack(winningItem) {
    if (!rouletteTrack) {
      throw new Error(
        "Rulet alanı bulunamadı."
      );
    }

    const availableItems =
      caseItems.length > 0
        ? caseItems
        : [winningItem];

    rouletteTrack.innerHTML = "";

    const winningIndex = 35;
    const totalItems = 45;

    for (
      let index = 0;
      index < totalItems;
      index += 1
    ) {
      let selectedItem;

      if (index === winningIndex) {
        selectedItem = winningItem;
      } else {
        const randomIndex = Math.floor(
          Math.random() *
          availableItems.length
        );

        selectedItem =
          availableItems[randomIndex];
      }

      rouletteTrack.appendChild(
        createRouletteItem(selectedItem)
      );
    }

    return winningIndex;
  }

  function resetRoulette() {
    rouletteTrack.style.transition =
      "none";

    rouletteTrack.style.transform =
      "translateX(0px)";

    void rouletteTrack.offsetWidth;
  }

  function runRoulette(winningIndex) {
    const rouletteWindow =
      rouletteTrack.parentElement;

    const firstItem =
      rouletteTrack.querySelector(
        ".roulette-item"
      );

    if (!rouletteWindow || !firstItem) {
      throw new Error(
        "Rulet animasyonu başlatılamadı."
      );
    }

    const itemWidth =
      firstItem.getBoundingClientRect().width;

    const trackStyle =
      window.getComputedStyle(
        rouletteTrack
      );

    const gap =
      Number.parseFloat(trackStyle.gap) ||
      14;

    const windowCenter =
      rouletteWindow.clientWidth / 2;

    const itemCenter =
      itemWidth / 2;

    const randomOffset =
      Math.floor(Math.random() * 44) - 22;

    const targetPosition =
      winningIndex * (itemWidth + gap) -
      windowCenter +
      itemCenter +
      randomOffset;

    rouletteTrack.style.transition =
      "transform 6s cubic-bezier(0.08, 0.68, 0.12, 1)";

    rouletteTrack.style.transform =
      `translateX(-${targetPosition}px)`;
  }

  function showResult(item) {
    const rarityClass =
      getRarityClass(item.rarity);

    resultName.textContent =
      item.name;

    resultRarity.textContent =
      item.rarity;

    resultValue.textContent =
      `${formatCoin(item.value)} coin değerinde`;

    resultImageContainer.className =
      `case-result-image rarity-background-${rarityClass}`;

    if (item.image) {
      resultImage.src = item.image;
      resultImage.alt = item.name;
      resultImage.classList.remove(
        "hidden"
      );

      resultRarityFallback.classList.add(
        "hidden"
      );
    } else {
      resultImage.classList.add(
        "hidden"
      );

      resultRarityFallback.textContent =
        item.rarity;

      resultRarityFallback.classList.remove(
        "hidden"
      );
    }

    resultBox.classList.remove("hidden");
    resultBox.classList.add(
      "case-result-visible"
    );
  }

  function hideResult() {
    resultBox.classList.add("hidden");
    resultBox.classList.remove(
      "case-result-visible"
    );
  }

  async function openCase() {
    if (isOpening || !openButton) {
      return;
    }

    isOpening = true;

    hideResult();

    openButton.disabled = true;
    openButton.textContent =
      "Kasa açılıyor...";

    caseMessage.textContent = "";
    caseMessage.className =
      "case-message";

    rouletteOverlay?.classList.remove(
      "hidden"
    );

    try {
      const caseId =
        openButton.dataset.caseId;

      const response = await fetch(
        `/api/cases/${caseId}/open`,
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
        }
      );

      let data;

      try {
        data = await response.json();
      } catch {
        throw new Error(
          "Sunucudan geçersiz cevap geldi."
        );
      }

      if (!response.ok || !data.success) {
        throw new Error(
          data.message ||
          "Kasa açılamadı."
        );
      }

      if (!data.item) {
        throw new Error(
          "Kazanan skin bilgisi gelmedi."
        );
      }

      const winningIndex =
        createRandomTrack(data.item);

      resetRoulette();

      rouletteOverlay?.classList.add(
        "hidden"
      );

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          runRoulette(winningIndex);
        });
      });

      window.setTimeout(() => {
        showResult(data.item);

        let successMessage =
          data.message ||
          `${data.item.name} kazandın.`;

          if (data.earnedXp) {
  successMessage +=
    ` Seviye ${data.level} • ` +
    `Toplam ${formatCoin(data.totalXp)} XP`;
}

        if (
          Array.isArray(
            data.unlockedAchievements
          ) &&
          data.unlockedAchievements.length > 0
        ) {
          const achievementText =
            data.unlockedAchievements
              .map((achievement) => {
                return (
                  `${achievement.icon} ` +
                  `${achievement.name} ` +
                  `(+${formatCoin(
                    achievement.reward
                  )} coin)`
                );
              })
              .join(" • ");

          successMessage +=
            ` Yeni başarım: ${achievementText}`;
        }

        caseMessage.textContent =
          successMessage;

        caseMessage.className =
          "case-message success-message";

        if (headerBalance) {
          headerBalance.textContent =
            formatCoin(data.newBalance);
        }

        openButton.disabled = false;
        openButton.textContent =
          "Kasayı Tekrar Aç";

        isOpening = false;
      }, 6200);
    } catch (error) {
      console.error(
        "Kasa açma hatası:",
        error
      );

      rouletteOverlay?.classList.add(
        "hidden"
      );

      caseMessage.textContent =
        error.message ||
        "Beklenmeyen hata oluştu.";

      caseMessage.className =
        "case-message error-message";

      openButton.disabled = false;
      openButton.textContent =
        "Tekrar Dene";

      isOpening = false;
    }
  }

  if (openButton) {
    openButton.addEventListener(
      "click",
      openCase
    );
  }

  if (openAgainButton) {
    openAgainButton.addEventListener(
      "click",
      () => {
        hideResult();
        openCase();
      }
    );
  }
});