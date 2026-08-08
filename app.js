require("dotenv").config();

const express = require("express");
const path = require("path");
const bcrypt = require("bcrypt");
const session = require("express-session");
const fs = require("fs");
const multer = require("multer");
const crypto = require("crypto");

const db = require("./config/database");

const app = express();

/*
|--------------------------------------------------------------------------
| Görsel yükleme yardımcıları
|--------------------------------------------------------------------------
*/

const itemUploadDirectory = path.join(
  __dirname,
  "public",
  "uploads",
  "items"
);

const caseUploadDirectory = path.join(
  __dirname,
  "public",
  "uploads",
  "cases"
);

fs.mkdirSync(itemUploadDirectory, {
  recursive: true,
});

fs.mkdirSync(caseUploadDirectory, {
  recursive: true,
});

const allowedImageMimeTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function createImageStorage(directory) {
  return multer.diskStorage({
    destination(req, file, callback) {
      callback(null, directory);
    },

    filename(req, file, callback) {
      const extension = path
        .extname(file.originalname)
        .toLowerCase();

      const uniqueName =
        `${Date.now()}-${crypto.randomUUID()}${extension}`;

      callback(null, uniqueName);
    },
  });
}

function imageFileFilter(req, file, callback) {
  if (!allowedImageMimeTypes.has(file.mimetype)) {
    return callback(
      new Error(
        "Yalnızca PNG, JPG, JPEG veya WEBP görselleri yüklenebilir."
      )
    );
  }

  callback(null, true);
}

const uploadItemImage = multer({
  storage: createImageStorage(
    itemUploadDirectory
  ),

  limits: {
    fileSize: 5 * 1024 * 1024,
  },

  fileFilter: imageFileFilter,
});

const uploadCaseImage = multer({
  storage: createImageStorage(
    caseUploadDirectory
  ),

  limits: {
    fileSize: 5 * 1024 * 1024,
  },

  fileFilter: imageFileFilter,
});

function deleteLocalImage(imagePath) {
  if (
    !imagePath ||
    !imagePath.startsWith("/uploads/")
  ) {
    return;
  }

  const relativePath = imagePath.replace(
    /^\/+/,
    ""
  );

  const absolutePath = path.join(
    __dirname,
    "public",
    relativePath
  );

  if (fs.existsSync(absolutePath)) {
    fs.unlinkSync(absolutePath);
  }
}

const PORT = Number(process.env.PORT) || 3000;

/*
|--------------------------------------------------------------------------
| Express ayarları
|--------------------------------------------------------------------------
*/

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(express.static(path.join(__dirname, "public")));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

/*
|--------------------------------------------------------------------------
| Session ayarları
|--------------------------------------------------------------------------
|
| Bu MemoryStore sistemi geliştirme ve demo için yeterlidir.
| Gerçek yayına geçerken MySQL tabanlı session store kullanılmalıdır.
|
*/

app.use(
  session({
    secret: process.env.SESSION_SECRET || "gelistirme-anahtari",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  })
);

/*
|--------------------------------------------------------------------------
| Ortak değişkenler
|--------------------------------------------------------------------------
*/

app.use(async (req, res, next) => {
  res.locals.user = null;
  res.locals.success = req.session.success || null;
  res.locals.error = req.session.error || null;

  delete req.session.success;
  delete req.session.error;

  if (!req.session.userId) {
    return next();
  }

  try {
    const [users] = await db.query(
      `
      SELECT
  id,
  username,
  email,
  balance,
  xp,
  role,
  created_at
FROM users
WHERE id = ?
LIMIT 1
      `,
      [req.session.userId]
    );

    if (users.length === 0) {
      req.session.destroy(() => {});
      return next();
    }

    req.user = users[0];
    res.locals.user = users[0];

    next();
  } catch (error) {
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Giriş kontrolü
|--------------------------------------------------------------------------
*/

function requireAuth(req, res, next) {
  if (!req.session.userId) {
    req.session.error = "Bu sayfaya girmek için giriş yapmalısın.";
    return res.redirect("/login");
  }

  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.userId) {
    req.session.error = "Admin paneline girmek için giriş yapmalısın.";
    return res.redirect("/login");
  }

  if (!req.user || req.user.role !== "admin") {
    return res.status(403).render("error", {
      title: "Yetkisiz Erişim",
      message: "Bu sayfaya erişmek için admin yetkisine sahip olmalısın.",
    });
  }

  next();
}

/*
|--------------------------------------------------------------------------
| Seviye ve XP yardımcıları
|--------------------------------------------------------------------------
*/

function getLevelFromXp(xpValue) {
  const xp = Math.max(0, Number(xpValue) || 0);

  /*
   * Her seviye için gereken toplam XP:
   * Seviye 1: 0
   * Seviye 2: 1.000
   * Seviye 3: 3.000
   * Seviye 4: 6.000
   * Seviye 5: 10.000
   */
  return Math.floor(
    (1 + Math.sqrt(1 + xp / 250)) / 2
  ) + 1;
}

function getTotalXpForLevel(levelValue) {
  const level = Math.max(
    1,
    Number(levelValue) || 1
  );

  if (level <= 1) {
    return 0;
  }

  return 500 * (level - 1) * (level - 2);
}

function getLevelProgress(xpValue) {
  const xp = Math.max(0, Number(xpValue) || 0);
  const level = getLevelFromXp(xp);

  const currentLevelStart =
    getTotalXpForLevel(level);

  const nextLevelStart =
    getTotalXpForLevel(level + 1);

  const xpInCurrentLevel =
    xp - currentLevelStart;

  const xpNeededForNextLevel =
    nextLevelStart - currentLevelStart;

  const progressPercent =
    xpNeededForNextLevel > 0
      ? Math.min(
          100,
          Math.max(
            0,
            (xpInCurrentLevel /
              xpNeededForNextLevel) *
              100
          )
        )
      : 100;

  return {
    level,
    totalXp: xp,
    currentLevelStart,
    nextLevelStart,
    xpInCurrentLevel,
    xpNeededForNextLevel,
    remainingXp: Math.max(
      nextLevelStart - xp,
      0
    ),
    progressPercent,
  };
}

async function checkAndUnlockAchievements(
  connection,
  userId
) {
  const unlockedAchievements = [];

  const [[openingStats]] = await connection.query(
    `
      SELECT
        COUNT(*) AS opening_count
      FROM openings
      WHERE user_id = ?
    `,
    [userId]
  );

  const [[inventoryStats]] = await connection.query(
    `
      SELECT
        COUNT(*) AS inventory_count
      FROM inventory
      WHERE user_id = ?
        AND sold_at IS NULL
    `,
    [userId]
  );

  const [[goldStats]] = await connection.query(
    `
      SELECT
        COUNT(*) AS gold_count
      FROM openings o
      INNER JOIN items i
        ON i.id = o.item_id
      WHERE o.user_id = ?
        AND i.rarity = 'Altın'
    `,
    [userId]
  );

  const [[valuableDropStats]] = await connection.query(
    `
      SELECT
        COUNT(*) AS valuable_drop_count
      FROM openings o
      INNER JOIN items i
        ON i.id = o.item_id
      WHERE o.user_id = ?
        AND i.value >= 10000
    `,
    [userId]
  );

  const [[dailyBonusStats]] = await connection.query(
    `
      SELECT
        COUNT(*) AS daily_bonus_count
      FROM daily_bonus_logs
      WHERE user_id = ?
    `,
    [userId]
  );

  const achievementConditions = [
    {
      code: "first_case",
      unlocked:
        Number(openingStats.opening_count) >= 1,
    },
    {
      code: "open_10_cases",
      unlocked:
        Number(openingStats.opening_count) >= 10,
    },
    {
      code: "open_50_cases",
      unlocked:
        Number(openingStats.opening_count) >= 50,
    },
    {
      code: "first_gold",
      unlocked:
        Number(goldStats.gold_count) >= 1,
    },
    {
      code: "valuable_drop",
      unlocked:
        Number(valuableDropStats.valuable_drop_count) >= 1,
    },
    {
      code: "collector",
      unlocked:
        Number(inventoryStats.inventory_count) >= 10,
    },
    {
      code: "daily_bonus_7",
      unlocked:
        Number(dailyBonusStats.daily_bonus_count) >= 7,
    },
  ];

  for (const condition of achievementConditions) {
    if (!condition.unlocked) {
      continue;
    }

    const [achievementRows] = await connection.query(
      `
        SELECT
          id,
          code,
          name,
          description,
          icon,
          reward
        FROM achievements
        WHERE code = ?
        LIMIT 1
      `,
      [condition.code]
    );

    if (achievementRows.length === 0) {
      continue;
    }

    const achievement = achievementRows[0];

    const [existingRows] = await connection.query(
      `
        SELECT id
        FROM user_achievements
        WHERE user_id = ?
          AND achievement_id = ?
        LIMIT 1
      `,
      [userId, achievement.id]
    );

    if (existingRows.length > 0) {
      continue;
    }

    await connection.query(
      `
        INSERT INTO user_achievements (
          user_id,
          achievement_id
        )
        VALUES (?, ?)
      `,
      [userId, achievement.id]
    );

    if (Number(achievement.reward) > 0) {
      await connection.query(
        `
          UPDATE users
          SET balance = balance + ?
          WHERE id = ?
        `,
        [achievement.reward, userId]
      );
    }

    unlockedAchievements.push({
      id: achievement.id,
      name: achievement.name,
      icon: achievement.icon,
      reward: Number(achievement.reward),
    });
  }

  return unlockedAchievements;
}

/*
|--------------------------------------------------------------------------
| Ana sayfa
|--------------------------------------------------------------------------
*/

app.get("/", async (req, res, next) => {
  try {
    const [cases] = await db.query(
      `
        SELECT
          cases.*,
          COUNT(case_items.id) AS item_count
        FROM cases
        LEFT JOIN case_items ON case_items.case_id = cases.id
        WHERE cases.is_active = 1
        GROUP BY cases.id
        ORDER BY cases.price ASC
      `
    );

    const [latestOpenings] = await db.query(
      `
        SELECT
          openings.id,
          openings.created_at,
          users.username,
          items.name AS item_name,
          items.rarity,
          items.value
        FROM openings
        INNER JOIN users ON users.id = openings.user_id
        INNER JOIN items ON items.id = openings.item_id
        ORDER BY openings.id DESC
        LIMIT 10
      `
    );

    res.render("index", {
      title: "CaseArena Demo",
      cases,
      latestOpenings,
    });
  } catch (error) {
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Kayıt sayfası
|--------------------------------------------------------------------------
*/

app.get("/register", (req, res) => {
  if (req.session.userId) {
    return res.redirect("/");
  }

  res.render("register", {
    title: "Kayıt Ol",
  });
});

/*
|--------------------------------------------------------------------------
| Kayıt işlemi
|--------------------------------------------------------------------------
*/

app.post("/register", async (req, res, next) => {
  try {
    const username = String(req.body.username || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const passwordConfirm = String(req.body.passwordConfirm || "");

    if (!username || !email || !password || !passwordConfirm) {
      req.session.error = "Tüm alanları doldurmalısın.";
      return res.redirect("/register");
    }

    if (username.length < 3 || username.length > 30) {
      req.session.error =
        "Kullanıcı adı en az 3, en fazla 30 karakter olmalıdır.";
      return res.redirect("/register");
    }

    if (!email.includes("@")) {
      req.session.error = "Geçerli bir e-posta adresi yazmalısın.";
      return res.redirect("/register");
    }

    if (password.length < 6) {
      req.session.error = "Şifre en az 6 karakter olmalıdır.";
      return res.redirect("/register");
    }

    if (password !== passwordConfirm) {
      req.session.error = "Şifreler birbiriyle uyuşmuyor.";
      return res.redirect("/register");
    }

    const [existingUsers] = await db.query(
      `
        SELECT id
        FROM users
        WHERE username = ? OR email = ?
        LIMIT 1
      `,
      [username, email]
    );

    if (existingUsers.length > 0) {
      req.session.error = "Bu kullanıcı adı veya e-posta zaten kullanılıyor.";
      return res.redirect("/register");
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const [result] = await db.query(
      `
        INSERT INTO users (username, email, password, balance)
        VALUES (?, ?, ?, 10000)
      `,
      [username, email, hashedPassword]
    );

    req.session.userId = result.insertId;
    req.session.success =
      "Hesabın oluşturuldu. 10.000 sanal coin hesabına eklendi.";

    res.redirect("/");
  } catch (error) {
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Giriş sayfası
|--------------------------------------------------------------------------
*/

app.get("/login", (req, res) => {
  if (req.session.userId) {
    return res.redirect("/");
  }

  res.render("login", {
    title: "Giriş Yap",
  });
});

/*
|--------------------------------------------------------------------------
| Giriş işlemi
|--------------------------------------------------------------------------
*/

app.post("/login", async (req, res, next) => {
  try {
    const login = String(req.body.login || "").trim();
    const password = String(req.body.password || "");

    if (!login || !password) {
      req.session.error = "Kullanıcı adı ve şifreyi yazmalısın.";
      return res.redirect("/login");
    }

    const [users] = await db.query(
      `
        SELECT *
        FROM users
        WHERE username = ? OR email = ?
        LIMIT 1
      `,
      [login, login.toLowerCase()]
    );

    if (users.length === 0) {
      req.session.error = "Kullanıcı adı, e-posta veya şifre hatalı.";
      return res.redirect("/login");
    }

    const user = users[0];

    const passwordMatches = await bcrypt.compare(password, user.password);

    if (!passwordMatches) {
      req.session.error = "Kullanıcı adı, e-posta veya şifre hatalı.";
      return res.redirect("/login");
    }

    req.session.userId = user.id;
    req.session.success = `Hoş geldin ${user.username}.`;

    res.redirect("/");
  } catch (error) {
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Çıkış
|--------------------------------------------------------------------------
*/

app.post("/logout", (req, res) => {
  req.session.destroy(() => {
    res.redirect("/");
  });
});



/*
|--------------------------------------------------------------------------
| Kasa detay sayfası
|--------------------------------------------------------------------------
*/

app.get("/case/:id", async (req, res, next) => {
  try {
    const caseId = Number(req.params.id);

    if (!Number.isInteger(caseId) || caseId <= 0) {
      return res.status(404).render("error", {
        title: "Kasa Bulunamadı",
        message: "Geçersiz kasa numarası.",
      });
    }

    const [cases] = await db.query(
      `
        SELECT *
        FROM cases
        WHERE id = ? AND is_active = 1
        LIMIT 1
      `,
      [caseId]
    );

    if (cases.length === 0) {
      return res.status(404).render("error", {
        title: "Kasa Bulunamadı",
        message: "Aradığın kasa bulunamadı veya aktif değil.",
      });
    }

    const [items] = await db.query(
      `
        SELECT
          items.id,
          items.name,
          items.rarity,
          items.value,
          items.image,
          case_items.chance
        FROM case_items
        INNER JOIN items ON items.id = case_items.item_id
        WHERE case_items.case_id = ?
        ORDER BY items.value ASC
      `,
      [caseId]
    );

    res.render("case", {
      title: cases[0].name,
      caseData: cases[0],
      items,
    });
  } catch (error) {
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Ağırlıklı rastgele ürün seçimi
|--------------------------------------------------------------------------
*/

function selectWeightedItem(items) {
  const totalChance = items.reduce((total, item) => {
    return total + Number(item.chance);
  }, 0);

  if (totalChance <= 0) {
    throw new Error("Kasadaki ürün oranları geçersiz.");
  }

  let randomNumber = Math.random() * totalChance;

  for (const item of items) {
    randomNumber -= Number(item.chance);

    if (randomNumber <= 0) {
      return item;
    }
  }

  return items[items.length - 1];
}

/*
|--------------------------------------------------------------------------
| Kasa açma API
|--------------------------------------------------------------------------
*/

app.post("/api/cases/:id/open", requireAuth, async (req, res) => {
  const caseId = Number(req.params.id);

  if (!Number.isInteger(caseId) || caseId <= 0) {
    return res.status(400).json({
      success: false,
      message: "Geçersiz kasa numarası.",
    });
  }

  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [users] = await connection.query(
      `
        SELECT id, username, balance
        FROM users
        WHERE id = ?
        FOR UPDATE
      `,
      [req.session.userId]
    );

    if (users.length === 0) {
      await connection.rollback();

      return res.status(401).json({
        success: false,
        message: "Kullanıcı hesabı bulunamadı.",
      });
    }

    const user = users[0];

    const [cases] = await connection.query(
      `
        SELECT *
        FROM cases
        WHERE id = ? AND is_active = 1
        LIMIT 1
      `,
      [caseId]
    );

    if (cases.length === 0) {
      await connection.rollback();

      return res.status(404).json({
        success: false,
        message: "Kasa bulunamadı.",
      });
    }

    const selectedCase = cases[0];

    if (Number(user.balance) < Number(selectedCase.price)) {
      await connection.rollback();

      return res.status(400).json({
        success: false,
        message: "Bu kasayı açmak için yeterli coinin yok.",
      });
    }

    const [items] = await connection.query(
      `
        SELECT
          items.id,
          items.name,
          items.rarity,
          items.value,
          items.image,
          case_items.chance
        FROM case_items
        INNER JOIN items ON items.id = case_items.item_id
        WHERE case_items.case_id = ?
      `,
      [caseId]
    );

    if (items.length === 0) {
      await connection.rollback();

      return res.status(400).json({
        success: false,
        message: "Bu kasanın içinde ürün bulunmuyor.",
      });
    }

    const winningItem = selectWeightedItem(items);

    const earnedXp = Math.max(
  10,
  Math.floor(Number(selectedCase.price) / 5)
);

await connection.query(
  `
    UPDATE users
    SET
      balance = balance - ?,
      xp = xp + ?
    WHERE id = ?
  `,
  [
    selectedCase.price,
    earnedXp,
    user.id,
  ]
);

    const [inventoryResult] = await connection.query(
      `
        INSERT INTO inventory (
          user_id,
          item_id,
          obtained_from_case_id
        )
        VALUES (?, ?, ?)
      `,
      [user.id, winningItem.id, selectedCase.id]
    );

    await connection.query(
      `
        INSERT INTO openings (
          user_id,
          case_id,
          item_id,
          case_price
        )
        VALUES (?, ?, ?, ?)
      `,
      [user.id, selectedCase.id, winningItem.id, selectedCase.price]
    );

    const unlockedAchievements =
  await checkAndUnlockAchievements(
    connection,
    user.id
  );

const [[updatedUser]] = await connection.query(
  `
    SELECT
      balance,
      xp
    FROM users
    WHERE id = ?
  `,
  [user.id]
);

const newBalance = Number(
  updatedUser.balance
);

const levelProgress =
  getLevelProgress(updatedUser.xp);


await connection.commit();

    return res.json({
  success: true,
  message:
    `${winningItem.name} kazandın. ` +
    `+${earnedXp.toLocaleString("tr-TR")} XP`,
  inventoryId: inventoryResult.insertId,
  newBalance,
  earnedXp,
  level: levelProgress.level,
  totalXp: levelProgress.totalXp,
  levelProgress: levelProgress.progressPercent,
  unlockedAchievements,
  item: {
        id: winningItem.id,
        name: winningItem.name,
        rarity: winningItem.rarity,
        value: Number(winningItem.value),
        image: winningItem.image,
      },
    });
  } catch (error) {
    await connection.rollback();

    console.error("Kasa açma hatası:", error);

    return res.status(500).json({
      success: false,
      message: "Kasa açılırken bir sunucu hatası oluştu.",
    });
  } finally {
    connection.release();
  }
});

/*
|--------------------------------------------------------------------------
| Envanter
|--------------------------------------------------------------------------
*/

app.get("/inventory", requireAuth, async (req, res, next) => {
  try {
    const allowedRarities = [
      "Mavi",
      "Mor",
      "Pembe",
      "Kırmızı",
      "Altın",
    ];

    const allowedSorts = [
      "newest",
      "oldest",
      "value-high",
      "value-low",
      "name",
    ];

    const rarity = String(
      req.query.rarity || ""
    ).trim();

    const sort = allowedSorts.includes(
      String(req.query.sort)
    )
      ? String(req.query.sort)
      : "newest";

    let orderBy = "inventory.id DESC";

    if (sort === "oldest") {
      orderBy = "inventory.id ASC";
    }

    if (sort === "value-high") {
      orderBy = "items.value DESC, inventory.id DESC";
    }

    if (sort === "value-low") {
      orderBy = "items.value ASC, inventory.id DESC";
    }

    if (sort === "name") {
      orderBy = "items.name ASC";
    }

    let query = `
      SELECT
        inventory.id,
        inventory.obtained_at,
        items.name,
        items.rarity,
        items.value,
        items.image,
        cases.name AS case_name
      FROM inventory
      INNER JOIN items
        ON items.id = inventory.item_id
      LEFT JOIN cases
        ON cases.id = inventory.obtained_from_case_id
      WHERE inventory.user_id = ?
        AND inventory.sold_at IS NULL
    `;

    const values = [req.session.userId];

    if (allowedRarities.includes(rarity)) {
      query += `
        AND items.rarity = ?
      `;

      values.push(rarity);
    }

    query += `
      ORDER BY ${orderBy}
    `;

    const [inventory] = await db.query(
      query,
      values
    );

    const [[allInventoryStats]] = await db.query(
      `
        SELECT
          COUNT(inv.id) AS total_items,
          COALESCE(SUM(i.value), 0) AS total_value,
          COALESCE(
            SUM(FLOOR(i.value * 0.8)),
            0
          ) AS total_sell_value
        FROM inventory inv
        INNER JOIN items i
          ON i.id = inv.item_id
        WHERE inv.user_id = ?
          AND inv.sold_at IS NULL
      `,
      [req.session.userId]
    );

    const visibleValue = inventory.reduce(
      (total, item) => {
        return total + Number(item.value);
      },
      0
    );

    res.render("inventory", {
      title: "Envanterim",
      inventory,
      visibleValue,
      filters: {
        rarity,
        sort,
      },
      stats: {
        totalItems: Number(
          allInventoryStats.total_items
        ),
        totalValue: Number(
          allInventoryStats.total_value
        ),
        totalSellValue: Number(
          allInventoryStats.total_sell_value
        ),
      },
    });
  } catch (error) {
    console.error("Envanter sayfası hatası:", error);
    next(error);
  }
});


/*
|--------------------------------------------------------------------------
| Envanterdeki ürünü sat
|--------------------------------------------------------------------------
*/

app.post(
  "/inventory/:inventoryId/sell",
  requireAuth,
  async (req, res, next) => {

   /*
|--------------------------------------------------------------------------
| Envanterde seçilen ürünleri toplu sat
|--------------------------------------------------------------------------
*/

app.post(
  "/inventory/sell-selected",
  requireAuth,
  async (req, res, next) => {
    let selectedIds = req.body.selected_items || [];

    if (!Array.isArray(selectedIds)) {
      selectedIds = [selectedIds];
    }

    selectedIds = selectedIds
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0);

    selectedIds = [...new Set(selectedIds)];

    if (selectedIds.length === 0) {
      req.session.error =
        "Satmak için en az bir skin seçmelisin.";

      return res.redirect("/inventory");
    }

    if (selectedIds.length > 200) {
      req.session.error =
        "Tek işlemde en fazla 200 skin satabilirsin.";

      return res.redirect("/inventory");
    }

    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      const placeholders = selectedIds
        .map(() => "?")
        .join(", ");

      const [inventoryItems] = await connection.query(
        `
          SELECT
            inv.id,
            inv.user_id,
            inv.sold_at,
            i.name,
            i.value
          FROM inventory inv
          INNER JOIN items i
            ON i.id = inv.item_id
          WHERE inv.user_id = ?
            AND inv.sold_at IS NULL
            AND inv.id IN (${placeholders})
          FOR UPDATE
        `,
        [
          req.session.userId,
          ...selectedIds,
        ]
      );

      if (inventoryItems.length === 0) {
        await connection.rollback();

        req.session.error =
          "Satılabilecek seçili skin bulunamadı.";

        return res.redirect("/inventory");
      }

      const totalSellValue = inventoryItems.reduce(
        (total, item) => {
          return (
            total +
            Math.floor(Number(item.value) * 0.8)
          );
        },
        0
      );

      const validInventoryIds = inventoryItems.map(
        (item) => item.id
      );

      const validPlaceholders = validInventoryIds
        .map(() => "?")
        .join(", ");

      await connection.query(
        `
          UPDATE inventory inv
          INNER JOIN items i
            ON i.id = inv.item_id
          SET
            inv.sold_at = NOW(),
            inv.sold_value = FLOOR(i.value * 0.8)
          WHERE inv.user_id = ?
            AND inv.sold_at IS NULL
            AND inv.id IN (${validPlaceholders})
        `,
        [
          req.session.userId,
          ...validInventoryIds,
        ]
      );

      await connection.query(
        `
          UPDATE users
          SET balance = balance + ?
          WHERE id = ?
        `,
        [
          totalSellValue,
          req.session.userId,
        ]
      );

      await connection.commit();

      req.session.success =
        `${inventoryItems.length} skin, ` +
        `${totalSellValue.toLocaleString(
          "tr-TR"
        )} coin karşılığında satıldı.`;

      res.redirect("/inventory");
    } catch (error) {
      await connection.rollback();

      console.error(
        "Toplu skin satma hatası:",
        error
      );

      next(error);
    } finally {
      connection.release();
    }
  }
);

/*
|--------------------------------------------------------------------------
| Envanterdeki tüm ürünleri sat
|--------------------------------------------------------------------------
*/

app.post(
  "/inventory/sell-all",
  requireAuth,
  async (req, res, next) => {
    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      const [inventoryItems] = await connection.query(
        `
          SELECT
            inv.id,
            i.value
          FROM inventory inv
          INNER JOIN items i
            ON i.id = inv.item_id
          WHERE inv.user_id = ?
            AND inv.sold_at IS NULL
          FOR UPDATE
        `,
        [req.session.userId]
      );

      if (inventoryItems.length === 0) {
        await connection.rollback();

        req.session.error =
          "Envanterinde satılabilecek skin bulunmuyor.";

        return res.redirect("/inventory");
      }

      const totalSellValue = inventoryItems.reduce(
        (total, item) => {
          return (
            total +
            Math.floor(Number(item.value) * 0.8)
          );
        },
        0
      );

      await connection.query(
        `
          UPDATE inventory inv
          INNER JOIN items i
            ON i.id = inv.item_id
          SET
            inv.sold_at = NOW(),
            inv.sold_value = FLOOR(i.value * 0.8)
          WHERE inv.user_id = ?
            AND inv.sold_at IS NULL
        `,
        [req.session.userId]
      );

      await connection.query(
        `
          UPDATE users
          SET balance = balance + ?
          WHERE id = ?
        `,
        [
          totalSellValue,
          req.session.userId,
        ]
      );

      await connection.commit();

      req.session.success =
        `Envanterindeki ${inventoryItems.length} skin, ` +
        `${totalSellValue.toLocaleString(
          "tr-TR"
        )} coin karşılığında satıldı.`;

      res.redirect("/inventory");
    } catch (error) {
      await connection.rollback();

      console.error(
        "Tüm envanteri satma hatası:",
        error
      );

      next(error);
    } finally {
      connection.release();
    }
  }
);

    const inventoryId = Number(req.params.inventoryId);

    if (!Number.isInteger(inventoryId) || inventoryId <= 0) {
      req.session.error = "Geçersiz envanter ürünü.";
      return res.redirect("/inventory");
    }

    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      const [inventoryItems] = await connection.query(
        `
          SELECT
            inventory.id,
            inventory.user_id,
            inventory.sold_at,
            items.name,
            items.value
          FROM inventory
          INNER JOIN items ON items.id = inventory.item_id
          WHERE inventory.id = ?
            AND inventory.user_id = ?
          FOR UPDATE
        `,
        [inventoryId, req.session.userId]
      );

      if (inventoryItems.length === 0) {
        await connection.rollback();

        req.session.error = "Envanter ürünü bulunamadı.";
        return res.redirect("/inventory");
      }

      const inventoryItem = inventoryItems[0];

      if (inventoryItem.sold_at) {
        await connection.rollback();

        req.session.error = "Bu ürün daha önce satılmış.";
        return res.redirect("/inventory");
      }

      const sellValue = Math.floor(Number(inventoryItem.value) * 0.8);

      await connection.query(
        `
          UPDATE inventory
          SET sold_at = NOW(),
              sold_value = ?
          WHERE id = ?
        `,
        [sellValue, inventoryId]
      );

      await connection.query(
        `
          UPDATE users
          SET balance = balance + ?
          WHERE id = ?
        `,
        [sellValue, req.session.userId]
      );

      await connection.commit();

      req.session.success =
        `${inventoryItem.name}, ${sellValue.toLocaleString(
          "tr-TR"
        )} coin karşılığında satıldı.`;

      res.redirect("/inventory");
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally {
      connection.release();
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kullanıcı yönetimi
|--------------------------------------------------------------------------
*/

app.get("/admin/users", requireAdmin, async (req, res, next) => {
  try {
    const search = String(req.query.search || "").trim();

    let query = `
      SELECT
        u.id,
        u.username,
        u.email,
        u.balance,
        u.role,
        u.created_at,
        COUNT(DISTINCT o.id) AS opening_count,
        COUNT(DISTINCT CASE
          WHEN inv.sold_at IS NULL THEN inv.id
        END) AS inventory_count
      FROM users u
      LEFT JOIN openings o
        ON o.user_id = u.id
      LEFT JOIN inventory inv
        ON inv.user_id = u.id
    `;

    const queryValues = [];

    if (search) {
      query += `
        WHERE
          u.username LIKE ?
          OR u.email LIKE ?
      `;

      queryValues.push(
        `%${search}%`,
        `%${search}%`
      );
    }

    query += `
      GROUP BY
        u.id,
        u.username,
        u.email,
        u.balance,
        u.role,
        u.created_at
      ORDER BY u.id DESC
      LIMIT 100
    `;

    const [users] = await db.query(
      query,
      queryValues
    );

    const [[stats]] = await db.query(`
      SELECT
        COUNT(*) AS total_users,
        SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS admin_count,
        COALESCE(SUM(balance), 0) AS total_balance
      FROM users
    `);

    res.render("admin/users", {
      title: "Kullanıcı Yönetimi",
      users,
      search,
      stats: {
        totalUsers: Number(stats.total_users),
        adminCount: Number(stats.admin_count),
        totalBalance: Number(stats.total_balance),
      },
    });
  } catch (error) {
    console.error(
      "Kullanıcı yönetimi sayfası hatası:",
      error
    );

    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Admin - Kullanıcı detay sayfası
|--------------------------------------------------------------------------
*/

app.get(
  "/admin/users/:id",
  requireAdmin,
  async (req, res, next) => {
    try {
      const userId = Number(req.params.id);

      if (!Number.isInteger(userId) || userId <= 0) {
        req.session.error =
          "Geçersiz kullanıcı numarası.";

        return res.redirect("/admin/users");
      }

      const [users] = await db.query(
        `
          SELECT
            id,
            username,
            email,
            balance,
            role,
            last_daily_bonus_at,
            created_at
          FROM users
          WHERE id = ?
          LIMIT 1
        `,
        [userId]
      );

      if (users.length === 0) {
        req.session.error = "Kullanıcı bulunamadı.";
        return res.redirect("/admin/users");
      }

      const selectedUser = users[0];

      const [[openingStats]] = await db.query(
        `
          SELECT
            COUNT(*) AS opening_count,
            COALESCE(SUM(case_price), 0) AS spent_balance
          FROM openings
          WHERE user_id = ?
        `,
        [userId]
      );

      const [[inventoryStats]] = await db.query(
        `
          SELECT
            COUNT(inv.id) AS inventory_count,
            COALESCE(SUM(i.value), 0) AS inventory_value
          FROM inventory inv
          INNER JOIN items i
            ON i.id = inv.item_id
          WHERE inv.user_id = ?
            AND inv.sold_at IS NULL
        `,
        [userId]
      );

      const [recentOpenings] = await db.query(
        `
          SELECT
            o.id,
            o.created_at,
            c.name AS case_name,
            i.name AS item_name,
            i.rarity,
            i.value
          FROM openings o
          INNER JOIN cases c
            ON c.id = o.case_id
          INNER JOIN items i
            ON i.id = o.item_id
          WHERE o.user_id = ?
          ORDER BY o.id DESC
          LIMIT 10
        `,
        [userId]
      );

      res.render("admin/user-detail", {
        title: "Kullanıcı Detayı",
        selectedUser,
        stats: {
          openingCount: Number(
            openingStats.opening_count
          ),
          spentBalance: Number(
            openingStats.spent_balance
          ),
          inventoryCount: Number(
            inventoryStats.inventory_count
          ),
          inventoryValue: Number(
            inventoryStats.inventory_value
          ),
        },
        recentOpenings,
      });
    } catch (error) {
      console.error(
        "Kullanıcı detay sayfası hatası:",
        error
      );

      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kullanıcı bakiyesi değiştir
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/users/:id/balance",
  requireAdmin,
  async (req, res, next) => {
    const userId = Number(req.params.id);
    const amount = Number(req.body.amount);
    const operation = String(
      req.body.operation || ""
    );

    if (!Number.isInteger(userId) || userId <= 0) {
      req.session.error =
        "Geçersiz kullanıcı numarası.";

      return res.redirect("/admin/users");
    }

    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 100000000
    ) {
      req.session.error =
        "Geçerli bir coin miktarı yazmalısın.";

      return res.redirect(`/admin/users/${userId}`);
    }

    if (!["add", "remove"].includes(operation)) {
      req.session.error = "Geçersiz işlem türü.";

      return res.redirect(`/admin/users/${userId}`);
    }

    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      const [users] = await connection.query(
        `
          SELECT
            id,
            username,
            balance
          FROM users
          WHERE id = ?
          FOR UPDATE
        `,
        [userId]
      );

      if (users.length === 0) {
        await connection.rollback();

        req.session.error = "Kullanıcı bulunamadı.";
        return res.redirect("/admin/users");
      }

      const selectedUser = users[0];
      const currentBalance = Number(
        selectedUser.balance
      );

      let newBalance;

      if (operation === "add") {
        newBalance = currentBalance + amount;
      } else {
        newBalance = currentBalance - amount;

        if (newBalance < 0) {
          await connection.rollback();

          req.session.error =
            `Kullanıcının yalnızca ${currentBalance.toLocaleString(
              "tr-TR"
            )} coini bulunuyor.`;

          return res.redirect(
            `/admin/users/${userId}`
          );
        }
      }

      await connection.query(
        `
          UPDATE users
          SET balance = ?
          WHERE id = ?
        `,
        [newBalance, userId]
      );

      await connection.commit();

      req.session.success =
        `${selectedUser.username} kullanıcısının bakiyesi ` +
        `${newBalance.toLocaleString(
          "tr-TR"
        )} coin olarak güncellendi.`;

      res.redirect(`/admin/users/${userId}`);
    } catch (error) {
      await connection.rollback();

      console.error(
        "Kullanıcı bakiye değiştirme hatası:",
        error
      );

      next(error);
    } finally {
      connection.release();
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kullanıcı yetkisini değiştir
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/users/:id/role",
  requireAdmin,
  async (req, res, next) => {
    try {
      const userId = Number(req.params.id);
      const role = String(req.body.role || "");

      if (!Number.isInteger(userId) || userId <= 0) {
        req.session.error =
          "Geçersiz kullanıcı numarası.";

        return res.redirect("/admin/users");
      }

      if (!["user", "admin"].includes(role)) {
        req.session.error = "Geçersiz yetki türü.";

        return res.redirect(`/admin/users/${userId}`);
      }

      /*
       * Giriş yapan admin kendi admin yetkisini
       * yanlışlıkla kaldıramasın.
       */
      if (
        userId === req.session.userId &&
        role !== "admin"
      ) {
        req.session.error =
          "Kendi admin yetkini kaldıramazsın.";

        return res.redirect(`/admin/users/${userId}`);
      }

      const [users] = await db.query(
        `
          SELECT
            id,
            username,
            role
          FROM users
          WHERE id = ?
          LIMIT 1
        `,
        [userId]
      );

      if (users.length === 0) {
        req.session.error = "Kullanıcı bulunamadı.";
        return res.redirect("/admin/users");
      }

      await db.query(
        `
          UPDATE users
          SET role = ?
          WHERE id = ?
        `,
        [role, userId]
      );

      req.session.success =
        `${users[0].username} kullanıcısının yetkisi ` +
        `${role === "admin" ? "Admin" : "Kullanıcı"} olarak güncellendi.`;

      res.redirect(`/admin/users/${userId}`);
    } catch (error) {
      console.error(
        "Kullanıcı yetki değiştirme hatası:",
        error
      );

      next(error);
    }
  }
);

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      req.session.error =
        "Görsel boyutu en fazla 5 MB olabilir.";

      return res.redirect(
        req.get("referer") || "/"
      );
    }

    req.session.error =
      `Dosya yükleme hatası: ${error.message}`;

    return res.redirect(
      req.get("referer") || "/"
    );
  }

  if (
    error.message &&
    error.message.includes(
      "Yalnızca PNG"
    )
  ) {
    req.session.error = error.message;

    return res.redirect(
      req.get("referer") || "/"
    );
  }

  next(error);
});

/*
|--------------------------------------------------------------------------
| 404 sayfası
|--------------------------------------------------------------------------
*/

/*
|--------------------------------------------------------------------------
| Admin paneli
|--------------------------------------------------------------------------
*/

app.get("/admin", requireAdmin, async (req, res, next) => {
  try {
    const [[userStats]] = await db.query(`
      SELECT
        COUNT(*) AS total_users,
        COALESCE(SUM(balance), 0) AS total_balance
      FROM users
    `);

    const [[caseStats]] = await db.query(`
      SELECT
        COUNT(*) AS total_cases,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_cases
      FROM cases
    `);

    const [[itemStats]] = await db.query(`
      SELECT
        COUNT(*) AS total_items,
        COALESCE(SUM(value), 0) AS total_item_value
      FROM items
    `);

    const [[openingStats]] = await db.query(`
      SELECT
        COUNT(*) AS total_openings
      FROM openings
    `);

    const [latestUsers] = await db.query(`
      SELECT
        id,
        username,
        email,
        balance,
        role,
        created_at
      FROM users
      ORDER BY id DESC
      LIMIT 8
    `);

    const [cases] = await db.query(`
      SELECT
        cases.id,
        cases.name,
        cases.price,
        cases.is_active,
        COUNT(case_items.id) AS item_count
      FROM cases
      LEFT JOIN case_items
        ON case_items.case_id = cases.id
      GROUP BY
        cases.id,
        cases.name,
        cases.price,
        cases.is_active
      ORDER BY cases.id DESC
    `);

    const [items] = await db.query(`
      SELECT
        id,
        name,
        rarity,
        value,
        image,
        created_at
      FROM items
      ORDER BY id DESC
      LIMIT 10
    `);

    res.render("admin/dashboard", {
      title: "Admin Paneli",
      stats: {
        totalUsers: Number(userStats.total_users),
        totalBalance: Number(userStats.total_balance),
        totalCases: Number(caseStats.total_cases),
        activeCases: Number(caseStats.active_cases),
        totalItems: Number(itemStats.total_items),
        totalItemValue: Number(itemStats.total_item_value),
        totalOpenings: Number(openingStats.total_openings),
      },
      latestUsers,
      cases,
      items,
    });
  } catch (error) {
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Admin - Skin listesi
|--------------------------------------------------------------------------
*/

app.get("/admin/items", requireAdmin, async (req, res, next) => {
  try {
    const [items] = await db.query(`
      SELECT
        i.id,
        i.name,
        i.rarity,
        i.value,
        i.image,
        i.created_at,
        (
          SELECT COUNT(*)
          FROM case_items ci
          WHERE ci.item_id = i.id
        ) AS case_count
      FROM items i
      ORDER BY i.id DESC
    `);

    res.render("admin/items", {
      title: "Skin Yönetimi",
      items,
    });
  } catch (error) {
    console.error("Skin yönetimi sayfası hatası:", error);
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Admin - Yeni skin ekle
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/items",
  requireAdmin,
  uploadItemImage.single("image_file"),
  async (req, res, next) => {
    try {
      const name = String(
        req.body.name || ""
      ).trim();

      const rarity = String(
        req.body.rarity || ""
      ).trim();

      const value = Number(req.body.value);

      const imageUrl = String(
        req.body.image_url || ""
      ).trim();

      const allowedRarities = [
        "Mavi",
        "Mor",
        "Pembe",
        "Kırmızı",
        "Altın",
      ];

      if (!name || !rarity || !Number.isFinite(value)) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Skin adı, nadirlik ve değer alanlarını doldurmalısın.";

        return res.redirect("/admin/items");
      }

      if (
        name.length < 3 ||
        name.length > 120
      ) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Skin adı en az 3, en fazla 120 karakter olmalıdır.";

        return res.redirect("/admin/items");
      }

      if (!allowedRarities.includes(rarity)) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Geçersiz nadirlik seçimi.";

        return res.redirect("/admin/items");
      }

      if (
        value < 0 ||
        value > 100000000
      ) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Skin değeri geçersiz.";

        return res.redirect("/admin/items");
      }

      let image = imageUrl || null;

      if (req.file) {
        image =
          `/uploads/items/${req.file.filename}`;
      }

      await db.query(
        `
          INSERT INTO items (
            name,
            rarity,
            value,
            image
          )
          VALUES (?, ?, ?, ?)
        `,
        [
          name,
          rarity,
          value,
          image,
        ]
      );

      req.session.success =
        `${name} başarıyla eklendi.`;

      res.redirect("/admin/items");
    } catch (error) {
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }

      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Skin düzenleme sayfası
|--------------------------------------------------------------------------
*/

app.get(
  "/admin/items/:id/edit",
  requireAdmin,
  async (req, res, next) => {
    try {
      const itemId = Number(req.params.id);

      if (!Number.isInteger(itemId) || itemId <= 0) {
        req.session.error = "Geçersiz skin numarası.";

        return res.redirect("/admin/items");
      }

      const [items] = await db.query(
        `
          SELECT
            id,
            name,
            rarity,
            value,
            image,
            created_at
          FROM items
          WHERE id = ?
          LIMIT 1
        `,
        [itemId]
      );

      if (items.length === 0) {
        req.session.error = "Skin bulunamadı.";

        return res.redirect("/admin/items");
      }

      res.render("admin/item-edit", {
        title: "Skin Düzenle",
        item: items[0],
      });
    } catch (error) {
      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Skin düzenleme işlemi
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/items/:id/edit",
  requireAdmin,
  uploadItemImage.single("image_file"),
  async (req, res, next) => {
    try {
      const itemId = Number(req.params.id);

      const name = String(
        req.body.name || ""
      ).trim();

      const rarity = String(
        req.body.rarity || ""
      ).trim();

      const value = Number(req.body.value);

      const imageUrl = String(
        req.body.image_url || ""
      ).trim();

      const removeImage =
        req.body.remove_image === "1";

      const allowedRarities = [
        "Mavi",
        "Mor",
        "Pembe",
        "Kırmızı",
        "Altın",
      ];

      if (
        !Number.isInteger(itemId) ||
        itemId <= 0
      ) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Geçersiz skin numarası.";

        return res.redirect("/admin/items");
      }

      const [existingItems] = await db.query(
        `
          SELECT
            id,
            name,
            image
          FROM items
          WHERE id = ?
          LIMIT 1
        `,
        [itemId]
      );

      if (existingItems.length === 0) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Skin bulunamadı.";

        return res.redirect("/admin/items");
      }

      if (
        !name ||
        !allowedRarities.includes(rarity) ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > 100000000
      ) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Skin bilgileri geçersiz.";

        return res.redirect(
          `/admin/items/${itemId}/edit`
        );
      }

      const oldImage =
        existingItems[0].image;

      let newImage = oldImage;

      if (removeImage) {
        newImage = null;
      }

      if (imageUrl) {
        newImage = imageUrl;
      }

      if (req.file) {
        newImage =
          `/uploads/items/${req.file.filename}`;
      }

      await db.query(
        `
          UPDATE items
          SET
            name = ?,
            rarity = ?,
            value = ?,
            image = ?
          WHERE id = ?
        `,
        [
          name,
          rarity,
          value,
          newImage,
          itemId,
        ]
      );

      if (
        oldImage &&
        oldImage !== newImage
      ) {
        deleteLocalImage(oldImage);
      }

      req.session.success =
        `${name} başarıyla güncellendi.`;

      res.redirect("/admin/items");
    } catch (error) {
      if (
        req.file &&
        fs.existsSync(req.file.path)
      ) {
        fs.unlinkSync(req.file.path);
      }

      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Skin sil
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/items/:id/delete",
  requireAdmin,
  async (req, res, next) => {
    const itemId = Number(req.params.id);

    if (!Number.isInteger(itemId) || itemId <= 0) {
      req.session.error = "Geçersiz skin numarası.";

      return res.redirect("/admin/items");
    }

    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      const [items] = await connection.query(
        `
          SELECT
          id,
          name,
          image
          FROM items
          WHERE id = ?
          FOR UPDATE
        `,
        [itemId]
      );

      if (items.length === 0) {
        await connection.rollback();

        req.session.error = "Silinecek skin bulunamadı.";

        return res.redirect("/admin/items");
      }

      const [inventoryCount] = await connection.query(
        `
          SELECT COUNT(*) AS total
          FROM inventory
          WHERE item_id = ?
        `,
        [itemId]
      );

      const [openingCount] = await connection.query(
        `
          SELECT COUNT(*) AS total
          FROM openings
          WHERE item_id = ?
        `,
        [itemId]
      );

      if (
        Number(inventoryCount[0].total) > 0 ||
        Number(openingCount[0].total) > 0
      ) {
        await connection.rollback();

        req.session.error =
          "Bu skin daha önce kazanıldığı için silinemez. Bunun yerine düzenleyebilirsin.";

        return res.redirect("/admin/items");
      }

      await connection.query(
        `
          DELETE FROM case_items
          WHERE item_id = ?
        `,
        [itemId]
      );

      await connection.query(
        `
          DELETE FROM items
          WHERE id = ?
        `,
        [itemId]
      );

      await connection.commit();

      deleteLocalImage(items[0].image);

      req.session.success =
        `${items[0].name} başarıyla silindi.`;

      res.redirect("/admin/items");
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally {
      connection.release();
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kasa listesi
|--------------------------------------------------------------------------
*/

app.get("/admin/cases", requireAdmin, async (req, res, next) => {
  try {
    const [cases] = await db.query(`
      SELECT
        c.id,
        c.name,
        c.description,
        c.price,
        c.image,
        c.is_active,
        c.created_at,
        COUNT(ci.id) AS item_count,
        COALESCE(SUM(ci.chance), 0) AS total_chance
      FROM cases c
      LEFT JOIN case_items ci
        ON ci.case_id = c.id
      GROUP BY
        c.id,
        c.name,
        c.description,
        c.price,
        c.image,
        c.is_active,
        c.created_at
      ORDER BY c.id DESC
    `);

    res.render("admin/cases", {
      title: "Kasa Yönetimi",
      cases,
    });
  } catch (error) {
    console.error("Kasa yönetimi sayfası hatası:", error);
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Admin - Yeni kasa oluştur
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/cases",
  requireAdmin,
  uploadCaseImage.single("image_file"),
  async (req, res, next) => {
    try {
      const name = String(
        req.body.name || ""
      ).trim();

      const description = String(
        req.body.description || ""
      ).trim();

      const price = Number(req.body.price);

      const imageUrl = String(
        req.body.image_url || ""
      ).trim();

      const isActive =
        req.body.is_active === "1" ? 1 : 0;

      if (!name || !Number.isFinite(price)) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Kasa adı ve fiyat alanlarını doldurmalısın.";

        return res.redirect("/admin/cases");
      }

      let image = imageUrl || null;

      if (req.file) {
        image =
          `/uploads/cases/${req.file.filename}`;
      }

      const [result] = await db.query(
        `
          INSERT INTO cases (
            name,
            description,
            price,
            image,
            is_active
          )
          VALUES (?, ?, ?, ?, ?)
        `,
        [
          name,
          description || null,
          price,
          image,
          isActive,
        ]
      );

      req.session.success =
        `${name} oluşturuldu.`;

      res.redirect(
        `/admin/cases/${result.insertId}/edit`
      );
    } catch (error) {
      if (
        req.file &&
        fs.existsSync(req.file.path)
      ) {
        fs.unlinkSync(req.file.path);
      }

      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kasa düzenleme sayfası
|--------------------------------------------------------------------------
*/

app.get(
  "/admin/cases/:id/edit",
  requireAdmin,
  async (req, res, next) => {
    try {
      const caseId = Number(req.params.id);

      if (!Number.isInteger(caseId) || caseId <= 0) {
        req.session.error = "Geçersiz kasa numarası.";
        return res.redirect("/admin/cases");
      }

      const [cases] = await db.query(
        `
          SELECT
            id,
            name,
            description,
            price,
            image,
            is_active,
            created_at
          FROM cases
          WHERE id = ?
          LIMIT 1
        `,
        [caseId]
      );

      if (cases.length === 0) {
        req.session.error = "Kasa bulunamadı.";
        return res.redirect("/admin/cases");
      }

      const [allItems] = await db.query(`
        SELECT
          id,
          name,
          rarity,
          value,
          image
        FROM items
        ORDER BY
          value ASC,
          name ASC
      `);

      const [caseItems] = await db.query(
        `
          SELECT
            ci.id AS case_item_id,
            ci.case_id,
            ci.item_id,
            ci.chance,
            i.name,
            i.rarity,
            i.value,
            i.image
          FROM case_items ci
          INNER JOIN items i
            ON i.id = ci.item_id
          WHERE ci.case_id = ?
          ORDER BY
            ci.chance DESC,
            i.value ASC
        `,
        [caseId]
      );

      const totalChance = caseItems.reduce(
        (total, item) => total + Number(item.chance),
        0
      );

      res.render("admin/case-edit", {
        title: "Kasa Düzenle",
        caseData: cases[0],
        allItems,
        caseItems,
        totalChance,
      });
    } catch (error) {
      console.error("Kasa düzenleme sayfası hatası:", error);
      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kasa bilgilerini güncelle
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/cases/:id/edit",
  requireAdmin,
  uploadCaseImage.single("image_file"),
  async (req, res, next) => {
    try {
      const caseId = Number(req.params.id);

      const name = String(
        req.body.name || ""
      ).trim();

      const description = String(
        req.body.description || ""
      ).trim();

      const price = Number(req.body.price);

      const imageUrl = String(
        req.body.image_url || ""
      ).trim();

      const removeImage =
        req.body.remove_image === "1";

      const isActive =
        req.body.is_active === "1" ? 1 : 0;

      if (
        !Number.isInteger(caseId) ||
        caseId <= 0
      ) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Geçersiz kasa numarası.";

        return res.redirect("/admin/cases");
      }

      const [existingCases] = await db.query(
        `
          SELECT
            id,
            image
          FROM cases
          WHERE id = ?
          LIMIT 1
        `,
        [caseId]
      );

      if (existingCases.length === 0) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Kasa bulunamadı.";

        return res.redirect("/admin/cases");
      }

      if (
        !name ||
        !Number.isFinite(price) ||
        price < 0 ||
        price > 100000000
      ) {
        if (req.file) {
          fs.unlinkSync(req.file.path);
        }

        req.session.error =
          "Kasa bilgileri geçersiz.";

        return res.redirect(
          `/admin/cases/${caseId}/edit`
        );
      }

      const oldImage =
        existingCases[0].image;

      let newImage = oldImage;

      if (removeImage) {
        newImage = null;
      }

      if (imageUrl) {
        newImage = imageUrl;
      }

      if (req.file) {
        newImage =
          `/uploads/cases/${req.file.filename}`;
      }

      await db.query(
        `
          UPDATE cases
          SET
            name = ?,
            description = ?,
            price = ?,
            image = ?,
            is_active = ?
          WHERE id = ?
        `,
        [
          name,
          description || null,
          price,
          newImage,
          isActive,
          caseId,
        ]
      );

      if (
        oldImage &&
        oldImage !== newImage
      ) {
        deleteLocalImage(oldImage);
      }

      req.session.success =
        `${name} başarıyla güncellendi.`;

      res.redirect(
        `/admin/cases/${caseId}/edit`
      );
    } catch (error) {
      if (
        req.file &&
        fs.existsSync(req.file.path)
      ) {
        fs.unlinkSync(req.file.path);
      }

      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kasaya skin ekle
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/cases/:id/items",
  requireAdmin,
  async (req, res, next) => {
    try {
      const caseId = Number(req.params.id);
      const itemId = Number(req.body.item_id);
      const chance = Number(req.body.chance);

      if (!Number.isInteger(caseId) || caseId <= 0) {
        req.session.error = "Geçersiz kasa numarası.";
        return res.redirect("/admin/cases");
      }

      if (!Number.isInteger(itemId) || itemId <= 0) {
        req.session.error = "Geçerli bir skin seçmelisin.";
        return res.redirect(`/admin/cases/${caseId}/edit`);
      }

      if (!Number.isFinite(chance) || chance <= 0 || chance > 100) {
        req.session.error =
          "Çıkma oranı 0'dan büyük ve 100'den küçük veya eşit olmalıdır.";

        return res.redirect(`/admin/cases/${caseId}/edit`);
      }

      const [caseRows] = await db.query(
        `
          SELECT id
          FROM cases
          WHERE id = ?
          LIMIT 1
        `,
        [caseId]
      );

      if (caseRows.length === 0) {
        req.session.error = "Kasa bulunamadı.";
        return res.redirect("/admin/cases");
      }

      const [itemRows] = await db.query(
        `
          SELECT id, name
          FROM items
          WHERE id = ?
          LIMIT 1
        `,
        [itemId]
      );

      if (itemRows.length === 0) {
        req.session.error = "Skin bulunamadı.";
        return res.redirect(`/admin/cases/${caseId}/edit`);
      }

      const [existing] = await db.query(
        `
          SELECT id
          FROM case_items
          WHERE case_id = ?
            AND item_id = ?
          LIMIT 1
        `,
        [caseId, itemId]
      );

      if (existing.length > 0) {
        req.session.error =
          "Bu skin zaten kasanın içinde. Oranını düzenleyebilirsin.";

        return res.redirect(`/admin/cases/${caseId}/edit`);
      }

      const [[chanceResult]] = await db.query(
        `
          SELECT
            COALESCE(SUM(chance), 0) AS total_chance
          FROM case_items
          WHERE case_id = ?
        `,
        [caseId]
      );

      const newTotalChance =
        Number(chanceResult.total_chance) + chance;

      if (newTotalChance > 100.0001) {
        req.session.error =
          `Bu oran eklenirse toplam yüzde ${newTotalChance.toFixed(
            2
          )} olur. Toplam oran %100'ü geçemez.`;

        return res.redirect(`/admin/cases/${caseId}/edit`);
      }

      await db.query(
        `
          INSERT INTO case_items (
            case_id,
            item_id,
            chance
          )
          VALUES (?, ?, ?)
        `,
        [caseId, itemId, chance]
      );

      req.session.success =
        `${itemRows[0].name} kasaya eklendi.`;

      res.redirect(`/admin/cases/${caseId}/edit`);
    } catch (error) {
      console.error("Kasaya skin ekleme hatası:", error);
      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kasadaki skin oranını güncelle
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/cases/:caseId/items/:caseItemId/edit",
  requireAdmin,
  async (req, res, next) => {
    try {
      const caseId = Number(req.params.caseId);
      const caseItemId = Number(req.params.caseItemId);
      const chance = Number(req.body.chance);

      if (
        !Number.isInteger(caseId) ||
        caseId <= 0 ||
        !Number.isInteger(caseItemId) ||
        caseItemId <= 0
      ) {
        req.session.error = "Geçersiz kayıt numarası.";
        return res.redirect("/admin/cases");
      }

      if (!Number.isFinite(chance) || chance <= 0 || chance > 100) {
        req.session.error =
          "Çıkma oranı 0'dan büyük ve 100'den küçük veya eşit olmalıdır.";

        return res.redirect(`/admin/cases/${caseId}/edit`);
      }

      const [currentRows] = await db.query(
        `
          SELECT
            ci.id,
            ci.chance,
            i.name
          FROM case_items ci
          INNER JOIN items i
            ON i.id = ci.item_id
          WHERE ci.id = ?
            AND ci.case_id = ?
          LIMIT 1
        `,
        [caseItemId, caseId]
      );

      if (currentRows.length === 0) {
        req.session.error = "Kasa skini bulunamadı.";
        return res.redirect(`/admin/cases/${caseId}/edit`);
      }

      const [[chanceResult]] = await db.query(
        `
          SELECT
            COALESCE(SUM(chance), 0) AS total_chance
          FROM case_items
          WHERE case_id = ?
            AND id != ?
        `,
        [caseId, caseItemId]
      );

      const newTotalChance =
        Number(chanceResult.total_chance) + chance;

      if (newTotalChance > 100.0001) {
        req.session.error =
          `Bu değişiklik toplam oranı %${newTotalChance.toFixed(
            2
          )} yapar. Toplam %100'ü geçemez.`;

        return res.redirect(`/admin/cases/${caseId}/edit`);
      }

      await db.query(
        `
          UPDATE case_items
          SET chance = ?
          WHERE id = ?
            AND case_id = ?
        `,
        [chance, caseItemId, caseId]
      );

      req.session.success =
        `${currentRows[0].name} çıkma oranı güncellendi.`;

      res.redirect(`/admin/cases/${caseId}/edit`);
    } catch (error) {
      console.error("Skin oranı güncelleme hatası:", error);
      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Skini kasadan kaldır
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/cases/:caseId/items/:caseItemId/delete",
  requireAdmin,
  async (req, res, next) => {
    try {
      const caseId = Number(req.params.caseId);
      const caseItemId = Number(req.params.caseItemId);

      if (
        !Number.isInteger(caseId) ||
        caseId <= 0 ||
        !Number.isInteger(caseItemId) ||
        caseItemId <= 0
      ) {
        req.session.error = "Geçersiz kayıt numarası.";
        return res.redirect("/admin/cases");
      }

      const [rows] = await db.query(
        `
          SELECT
            ci.id,
            i.name
          FROM case_items ci
          INNER JOIN items i
            ON i.id = ci.item_id
          WHERE ci.id = ?
            AND ci.case_id = ?
          LIMIT 1
        `,
        [caseItemId, caseId]
      );

      if (rows.length === 0) {
        req.session.error = "Kasa skini bulunamadı.";
        return res.redirect(`/admin/cases/${caseId}/edit`);
      }

      await db.query(
        `
          DELETE FROM case_items
          WHERE id = ?
            AND case_id = ?
        `,
        [caseItemId, caseId]
      );

      req.session.success =
        `${rows[0].name} kasadan kaldırıldı.`;

      res.redirect(`/admin/cases/${caseId}/edit`);
    } catch (error) {
      console.error("Skini kasadan kaldırma hatası:", error);
      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kasayı aktif veya pasif yap
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/cases/:id/toggle",
  requireAdmin,
  async (req, res, next) => {
    try {
      const caseId = Number(req.params.id);

      if (!Number.isInteger(caseId) || caseId <= 0) {
        req.session.error = "Geçersiz kasa numarası.";
        return res.redirect("/admin/cases");
      }

      const [cases] = await db.query(
        `
          SELECT
            id,
            name,
            is_active
          FROM cases
          WHERE id = ?
          LIMIT 1
        `,
        [caseId]
      );

      if (cases.length === 0) {
        req.session.error = "Kasa bulunamadı.";
        return res.redirect("/admin/cases");
      }

      const newStatus = cases[0].is_active ? 0 : 1;

      if (newStatus === 1) {
        const [[caseStats]] = await db.query(
          `
            SELECT
              COUNT(*) AS item_count,
              COALESCE(SUM(chance), 0) AS total_chance
            FROM case_items
            WHERE case_id = ?
          `,
          [caseId]
        );

        if (Number(caseStats.item_count) === 0) {
          req.session.error =
            "İçinde skin bulunmayan kasa aktif edilemez.";

          return res.redirect("/admin/cases");
        }

        if (Math.abs(Number(caseStats.total_chance) - 100) > 0.01) {
          req.session.error =
            `Kasa aktif edilemez. Çıkma oranlarının toplamı %100 olmalıdır. Mevcut toplam: %${Number(
              caseStats.total_chance
            ).toFixed(2)}`;

          return res.redirect("/admin/cases");
        }
      }

      await db.query(
        `
          UPDATE cases
          SET is_active = ?
          WHERE id = ?
        `,
        [newStatus, caseId]
      );

      req.session.success =
        `${cases[0].name} ${
          newStatus ? "aktif" : "pasif"
        } duruma getirildi.`;

      res.redirect("/admin/cases");
    } catch (error) {
      console.error("Kasa durum değiştirme hatası:", error);
      next(error);
    }
  }
);

/*
|--------------------------------------------------------------------------
| Admin - Kasa sil
|--------------------------------------------------------------------------
*/

app.post(
  "/admin/cases/:id/delete",
  requireAdmin,
  async (req, res, next) => {
    const caseId = Number(req.params.id);

    if (!Number.isInteger(caseId) || caseId <= 0) {
      req.session.error = "Geçersiz kasa numarası.";
      return res.redirect("/admin/cases");
    }

    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      const [cases] = await connection.query(
        `
          SELECT
            id,
            name
          FROM cases
          WHERE id = ?
          FOR UPDATE
        `,
        [caseId]
      );

      if (cases.length === 0) {
        await connection.rollback();

        req.session.error = "Silinecek kasa bulunamadı.";
        return res.redirect("/admin/cases");
      }

      const [[openingResult]] = await connection.query(
        `
          SELECT COUNT(*) AS total
          FROM openings
          WHERE case_id = ?
        `,
        [caseId]
      );

      const [[inventoryResult]] = await connection.query(
        `
          SELECT COUNT(*) AS total
          FROM inventory
          WHERE obtained_from_case_id = ?
        `,
        [caseId]
      );

      if (
        Number(openingResult.total) > 0 ||
        Number(inventoryResult.total) > 0
      ) {
        await connection.rollback();

        req.session.error =
          "Bu kasa daha önce açıldığı için silinemez. Bunun yerine pasif yapabilirsin.";

        return res.redirect("/admin/cases");
      }

      await connection.query(
        `
          DELETE FROM case_items
          WHERE case_id = ?
        `,
        [caseId]
      );

      await connection.query(
        `
          DELETE FROM cases
          WHERE id = ?
        `,
        [caseId]
      );

      await connection.commit();

      req.session.success =
        `${cases[0].name} başarıyla silindi.`;

      res.redirect("/admin/cases");
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally {
      connection.release();
    }
  }
);

/*
|--------------------------------------------------------------------------
| Günlük bonus sayfası
|--------------------------------------------------------------------------
*/

app.get("/daily-bonus", requireAuth, async (req, res, next) => {
  try {
    const [users] = await db.query(
      `
        SELECT
          id,
          username,
          balance,
          last_daily_bonus_at
        FROM users
        WHERE id = ?
        LIMIT 1
      `,
      [req.session.userId]
    );

    if (users.length === 0) {
      req.session.destroy(() => {});
      return res.redirect("/login");
    }

    const currentUser = users[0];

    const bonusAmount = 500;
    const cooldownMilliseconds = 24 * 60 * 60 * 1000;

    let canClaim = true;
    let remainingMilliseconds = 0;

    if (currentUser.last_daily_bonus_at) {
      const lastClaimTime = new Date(
        currentUser.last_daily_bonus_at
      ).getTime();

      const nextClaimTime =
        lastClaimTime + cooldownMilliseconds;

      remainingMilliseconds =
        nextClaimTime - Date.now();

      canClaim = remainingMilliseconds <= 0;
    }

    const [bonusHistory] = await db.query(
      `
        SELECT
          amount,
          claimed_at
        FROM daily_bonus_logs
        WHERE user_id = ?
        ORDER BY id DESC
        LIMIT 10
      `,
      [req.session.userId]
    );

    const successMessage = req.session.success || null;
    const errorMessage = req.session.error || null;

    delete req.session.success;
    delete req.session.error;

    res.render("daily-bonus", {
  title: "Günlük Bonus",
  bonusAmount,
  canClaim,
  remainingMilliseconds: Math.max(
    remainingMilliseconds,
    0
  ),
  bonusHistory,
  successMessage,
  errorMessage,
});
  } catch (error) {
    console.error("Günlük bonus sayfası hatası:", error);
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Günlük bonusu alma
|--------------------------------------------------------------------------
*/

app.post("/daily-bonus", requireAuth, async (req, res, next) => {
  let connection;

  try {
    connection = await db.getConnection();

    await connection.beginTransaction();

    const bonusAmount = 500;
    const cooldownMilliseconds = 24 * 60 * 60 * 1000;

    const [users] = await connection.query(
      `
        SELECT
          id,
          balance,
          last_daily_bonus_at
        FROM users
        WHERE id = ?
        LIMIT 1
        FOR UPDATE
      `,
      [req.session.userId]
    );

    if (users.length === 0) {
      await connection.rollback();

      req.session.destroy(() => {});

      return res.redirect("/login");
    }

    const currentUser = users[0];

    if (currentUser.last_daily_bonus_at) {
      const lastClaimTime = new Date(
        currentUser.last_daily_bonus_at
      ).getTime();

      const nextClaimTime =
        lastClaimTime + cooldownMilliseconds;

      if (Date.now() < nextClaimTime) {
        await connection.rollback();

        req.session.error =
          "Günlük bonusunu zaten aldın. Süre dolunca tekrar deneyebilirsin.";

        return res.redirect("/daily-bonus");
      }
    }

    await connection.query(
      `
        UPDATE users
        SET
          balance = balance + ?,
          last_daily_bonus_at = NOW()
        WHERE id = ?
      `,
      [bonusAmount, req.session.userId]
    );

    await connection.query(
      `
        INSERT INTO daily_bonus_logs
          (user_id, amount, claimed_at)
        VALUES
          (?, ?, NOW())
      `,
      [req.session.userId, bonusAmount]
    );

    await connection.commit();

    req.session.success =
      `${bonusAmount} coin günlük bonus hesabına eklendi.`;

    return res.redirect("/daily-bonus");
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("Günlük bonus alma hatası:", error);

    next(error);
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

/*
|--------------------------------------------------------------------------
| Günlük bonus alma işlemi
|--------------------------------------------------------------------------
*/

app.post(
  "/daily-bonus/claim",
  requireAuth,
  async (req, res, next) => {
    const connection = await db.getConnection();

    try {
      await connection.query(
  `
    INSERT INTO daily_bonus_logs (
      user_id,
      amount
    )
    VALUES (?, ?)
  `,
  [req.session.userId, bonusAmount]
);

const unlockedAchievements =
  await checkAndUnlockAchievements(
    connection,
    req.session.userId
  );

await connection.commit();

      if (users.length === 0) {
        await connection.rollback();

        req.session.error = "Kullanıcı bulunamadı.";
        return res.redirect("/login");
      }

      const currentUser = users[0];

      const bonusAmount = 500;
      const cooldownMilliseconds =
        24 * 60 * 60 * 1000;

      if (currentUser.last_daily_bonus_at) {
        const lastClaimTime = new Date(
          currentUser.last_daily_bonus_at
        ).getTime();

        const nextClaimTime =
          lastClaimTime + cooldownMilliseconds;

        if (Date.now() < nextClaimTime) {
          await connection.rollback();

          req.session.error =
            "Günlük bonusunu daha önce aldın. Sürenin dolmasını beklemelisin.";

          return res.redirect("/daily-bonus");
        }
      }

      await connection.query(
        `
          UPDATE users
          SET
            balance = balance + ?,
            last_daily_bonus_at = NOW()
          WHERE id = ?
        `,
        [bonusAmount, req.session.userId]
      );

      await connection.query(
        `
          INSERT INTO daily_bonus_logs (
            user_id,
            amount
          )
          VALUES (?, ?)
        `,
        [req.session.userId, bonusAmount]
      );

      await connection.commit();

      let successMessage =
  `${bonusAmount.toLocaleString(
    "tr-TR"
  )} günlük bonus coini hesabına eklendi.`;

if (unlockedAchievements.length > 0) {
  const achievementNames =
    unlockedAchievements
      .map((achievement) => achievement.name)
      .join(", ");

  successMessage +=
    ` Yeni başarım kazandın: ${achievementNames}.`;
}

req.session.success = successMessage;

      res.redirect("/daily-bonus");
    } catch (error) {
      await connection.rollback();

      console.error("Günlük bonus alma hatası:", error);
      next(error);
    } finally {
      connection.release();
    }
  }
);

/*
|--------------------------------------------------------------------------
| Liderlik tablosu
|--------------------------------------------------------------------------
*/

app.get("/leaderboard", async (req, res, next) => {
  try {
    const [richestUsers] = await db.query(`
      SELECT
        id,
        username,
        balance,
        role,
        created_at
      FROM users
      ORDER BY balance DESC, id ASC
      LIMIT 20
    `);

    const [mostOpenings] = await db.query(`
      SELECT
        u.id,
        u.username,
        u.balance,
        COUNT(o.id) AS opening_count
      FROM users u
      LEFT JOIN openings o
        ON o.user_id = u.id
      GROUP BY
        u.id,
        u.username,
        u.balance
      ORDER BY
        opening_count DESC,
        u.id ASC
      LIMIT 20
    `);

    const [mostValuableInventories] = await db.query(`
      SELECT
        u.id,
        u.username,
        COUNT(inv.id) AS item_count,
        COALESCE(SUM(i.value), 0) AS inventory_value
      FROM users u
      LEFT JOIN inventory inv
        ON inv.user_id = u.id
        AND inv.sold_at IS NULL
      LEFT JOIN items i
        ON i.id = inv.item_id
      GROUP BY
        u.id,
        u.username
      ORDER BY
        inventory_value DESC,
        item_count DESC,
        u.id ASC
      LIMIT 20
    `);

    const [bestDrops] = await db.query(`
      SELECT
        u.id,
        u.username,
        i.name AS item_name,
        i.rarity,
        i.value,
        i.image,
        o.created_at
      FROM openings o
      INNER JOIN users u
        ON u.id = o.user_id
      INNER JOIN items i
        ON i.id = o.item_id
      ORDER BY
        i.value DESC,
        o.id ASC
      LIMIT 20
    `);

    const [[generalStats]] = await db.query(`
      SELECT
        (SELECT COUNT(*) FROM users) AS total_users,
        (SELECT COUNT(*) FROM openings) AS total_openings,
        (
          SELECT COALESCE(SUM(balance), 0)
          FROM users
        ) AS total_balance,
        (
          SELECT COALESCE(MAX(i.value), 0)
          FROM openings o
          INNER JOIN items i
            ON i.id = o.item_id
        ) AS highest_drop_value
    `);

    res.render("leaderboard", {
      title: "Liderlik Tablosu",
      richestUsers,
      mostOpenings,
      mostValuableInventories,
      bestDrops,
      generalStats: {
        totalUsers: Number(generalStats.total_users),
        totalOpenings: Number(generalStats.total_openings),
        totalBalance: Number(generalStats.total_balance),
        highestDropValue: Number(generalStats.highest_drop_value),
      },
    });
  } catch (error) {
    console.error("Liderlik tablosu hatası:", error);
    next(error);
  }
});

/*
|--------------------------------------------------------------------------
| Kullanıcı profili
|--------------------------------------------------------------------------
*/

app.get("/profile", requireAuth, async (req, res, next) => {
  try {
    const userId = req.session.userId;

    const [users] = await db.query(
      `
        SELECT
          id,
          username,
          email,
          balance,
          role,
          created_at
        FROM users
        WHERE id = ?
        LIMIT 1
      `,
      [userId]
    );

    if (users.length === 0) {
      req.session.destroy(() => {});
      return res.redirect("/login");
    }

    const profileUser = users[0];

    const levelProgress =
  getLevelProgress(profileUser.xp);

    const [[openingStats]] = await db.query(
      `
        SELECT
          COUNT(*) AS total_openings
        FROM openings
        WHERE user_id = ?
      `,
      [userId]
    );

    const [[inventoryStats]] = await db.query(
      `
        SELECT
          COUNT(inv.id) AS item_count,
          COALESCE(SUM(i.value), 0) AS inventory_value
        FROM inventory inv
        INNER JOIN items i
          ON i.id = inv.item_id
        WHERE inv.user_id = ?
          AND inv.sold_at IS NULL
      `,
      [userId]
    );

    const [bestDropRows] = await db.query(
      `
        SELECT
          i.name,
          i.rarity,
          i.value,
          i.image,
          o.created_at
        FROM openings o
        INNER JOIN items i
          ON i.id = o.item_id
        WHERE o.user_id = ?
        ORDER BY
          i.value DESC,
          o.id ASC
        LIMIT 1
      `,
      [userId]
    );

    const [recentOpenings] = await db.query(
      `
        SELECT
          o.id,
          o.created_at,
          c.name AS case_name,
          i.name AS item_name,
          i.rarity,
          i.value,
          i.image
        FROM openings o
        INNER JOIN cases c
          ON c.id = o.case_id
        INNER JOIN items i
          ON i.id = o.item_id
        WHERE o.user_id = ?
        ORDER BY o.id DESC
        LIMIT 10
      `,
      [userId]
    );

    res.render("profile", {
  title: "Profilim",
  profileUser,
  levelProgress,
      stats: {
        totalOpenings: Number(openingStats.total_openings),
        itemCount: Number(inventoryStats.item_count),
        inventoryValue: Number(inventoryStats.inventory_value),
      },
      bestDrop: bestDropRows[0] || null,
      recentOpenings,
    });
  } catch (error) {
    console.error("Profil sayfası hatası:", error);
    next(error);
  }
});

app.post("/daily-bonus", requireAuth, async (req, res, next) => {
  try {
    const bonusAmount = 1000;

    const [users] = await db.query(
      `
      SELECT
        last_daily_bonus_at
      FROM users
      WHERE id = ?
      `,
      [req.session.userId]
    );

    if (users.length === 0) {
      req.session.error = "Kullanıcı bulunamadı.";
      return res.redirect("/");
    }

    const user = users[0];

    const now = new Date();

    if (user.last_daily_bonus_at) {
      const last = new Date(user.last_daily_bonus_at);

      const diff =
        now.getTime() - last.getTime();

      if (diff < 24 * 60 * 60 * 1000) {
        req.session.error =
          "Günlük bonusunu zaten aldın.";

        return res.redirect("/");
      }
    }

    await db.query(
      `
      UPDATE users
      SET
        balance = balance + ?,
        last_daily_bonus_at = NOW()
      WHERE id = ?
      `,
      [
        bonusAmount,
        req.session.userId,
      ]
    );

    req.session.success =
      `${bonusAmount} coin hesabına eklendi.`;

    res.redirect("/");
  } catch (error) {
    next(error);
  }
});

app.use((req, res) => {
  res.status(404).render("error", {
    title: "Sayfa Bulunamadı",
    message: "Aradığın sayfa bulunamadı.",
  });
});

/*
|--------------------------------------------------------------------------
| Günlük bonusu alma
|--------------------------------------------------------------------------
*/

app.post("/daily-bonus", requireAuth, async (req, res, next) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const bonusAmount = 500;
    const cooldownMilliseconds = 24 * 60 * 60 * 1000;

    const [users] = await connection.query(
      `
        SELECT
          id,
          balance,
          last_daily_bonus_at
        FROM users
        WHERE id = ?
        LIMIT 1
        FOR UPDATE
      `,
      [req.session.userId]
    );

    if (users.length === 0) {
      await connection.rollback();
      req.session.destroy(() => {});
      return res.redirect("/login");
    }

    const currentUser = users[0];

    if (currentUser.last_daily_bonus_at) {
      const lastClaimTime = new Date(
        currentUser.last_daily_bonus_at
      ).getTime();

      const nextClaimTime =
        lastClaimTime + cooldownMilliseconds;

      if (Date.now() < nextClaimTime) {
        await connection.rollback();

        return res.redirect(
          "/daily-bonus?error=Bonusunu zaten aldın"
        );
      }
    }

    await connection.query(
      `
        UPDATE users
        SET
          balance = balance + ?,
          last_daily_bonus_at = NOW()
        WHERE id = ?
      `,
      [bonusAmount, req.session.userId]
    );

    await connection.query(
      `
        INSERT INTO daily_bonus_logs
          (user_id, amount, claimed_at)
        VALUES
          (?, ?, NOW())
      `,
      [
        req.session.userId,
        bonusAmount,
      ]
    );

    await connection.commit();

    return res.redirect(
      `/daily-bonus?success=${bonusAmount} coin hesabına eklendi`
    );
  } catch (error) {
    await connection.rollback();

    console.error(
      "Günlük bonus alma hatası:",
      error
    );

    next(error);
  } finally {
    connection.release();
  }
});

/*
|--------------------------------------------------------------------------
| Genel hata yakalama
|--------------------------------------------------------------------------
*/

app.use((error, req, res, next) => {
  console.error(error);

  res.status(500).render("error", {
    title: "Sunucu Hatası",
    message: "Beklenmeyen bir sunucu hatası oluştu.",
  });
});

/*
|--------------------------------------------------------------------------
| Sunucuyu başlat
|--------------------------------------------------------------------------
*/

async function startServer() {
  try {
    await db.query("SELECT 1");

    console.log("MySQL bağlantısı başarılı.");

    app.listen(PORT, () => {
      console.log(`Site çalışıyor: http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("MySQL bağlantısı kurulamadı.");
    console.error(error.message);
    process.exit(1);
  }
}

startServer();