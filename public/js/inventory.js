document.addEventListener("DOMContentLoaded", () => {
  const form =
    document.getElementById("bulkSellForm");

  const selectAll =
    document.getElementById("selectAllInventory");

  const checkboxes = Array.from(
    document.querySelectorAll(
      ".inventory-item-checkbox"
    )
  );

  const countElement =
    document.getElementById("selectedItemCount");

  const valueElement =
    document.getElementById("selectedSellValue");

  const sellButton =
    document.getElementById("sellSelectedButton");

  if (
    !form ||
    !selectAll ||
    checkboxes.length === 0
  ) {
    return;
  }

  function formatCoin(value) {
    return Number(value).toLocaleString("tr-TR");
  }

  function updateSelection() {
    const selected = checkboxes.filter(
      (checkbox) => checkbox.checked
    );

    const totalSellValue = selected.reduce(
      (total, checkbox) => {
        return (
          total +
          Number(checkbox.dataset.sellValue || 0)
        );
      },
      0
    );

    countElement.textContent =
      String(selected.length);

    valueElement.textContent =
      formatCoin(totalSellValue);

    sellButton.disabled =
      selected.length === 0;

    selectAll.checked =
      selected.length === checkboxes.length;

    selectAll.indeterminate =
      selected.length > 0 &&
      selected.length < checkboxes.length;

    checkboxes.forEach((checkbox) => {
      const card = checkbox.closest(
        ".inventory-card"
      );

      if (card) {
        card.classList.toggle(
          "inventory-card-selected",
          checkbox.checked
        );
      }
    });
  }

  selectAll.addEventListener("change", () => {
    checkboxes.forEach((checkbox) => {
      checkbox.checked = selectAll.checked;
    });

    updateSelection();
  });

  checkboxes.forEach((checkbox) => {
    checkbox.addEventListener(
      "change",
      updateSelection
    );
  });

  form.addEventListener("submit", (event) => {
    const selectedCount = checkboxes.filter(
      (checkbox) => checkbox.checked
    ).length;

    /*
     * Tek skin satış butonu formaction kullandığı için
     * toplu satış onayı yalnızca ana butona basıldığında gösterilir.
     */
    if (
      event.submitter &&
      event.submitter.id === "sellSelectedButton"
    ) {
      if (selectedCount === 0) {
        event.preventDefault();
        return;
      }

      const approved = window.confirm(
        `${selectedCount} seçili skini satmak istediğine emin misin?`
      );

      if (!approved) {
        event.preventDefault();
      }
    }
  });

  updateSelection();
});