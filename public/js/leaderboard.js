document.addEventListener("DOMContentLoaded", () => {
  const tabButtons =
    document.querySelectorAll(".leaderboard-tab");

  const panels =
    document.querySelectorAll(".leaderboard-panel");

  tabButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const targetId = button.dataset.target;

      tabButtons.forEach((tab) => {
        tab.classList.remove("active");
      });

      panels.forEach((panel) => {
        panel.classList.remove("active");
      });

      button.classList.add("active");

      const targetPanel =
        document.getElementById(targetId);

      if (targetPanel) {
        targetPanel.classList.add("active");
      }
    });
  });
});