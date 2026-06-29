import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import nodemailer from "nodemailer";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Set higher limits for base64 media payloads
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ limit: '100mb', extended: true }));

  // Ensure database and upload directories exist
  const uploadsDir = path.join(process.cwd(), "uploads");
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const dbPath = path.join(process.cwd(), "media_db.json");
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify([], null, 2), "utf8");
  }

  // Helper functions for Database
  const getMediaItems = (): any[] => {
    try {
      if (fs.existsSync(dbPath)) {
        const data = fs.readFileSync(dbPath, "utf8");
        return JSON.parse(data);
      }
    } catch (e) {
      console.error("Error reading media database:", e);
    }
    return [];
  };

  const saveMediaItems = (items: any[]) => {
    try {
      fs.writeFileSync(dbPath, JSON.stringify(items, null, 2), "utf8");
    } catch (e) {
      console.error("Error writing to media database:", e);
    }
  };

  // Serve static files from the uploads directory
  app.use("/uploads", express.static(uploadsDir));

  // --- API Endpoints ---

  // GET /api/media - Fetch all uploaded media items
  app.get("/api/media", (req, res) => {
    const items = getMediaItems();
    res.json(items);
  });

  // POST /api/upload - Handle base64 file upload and metadata insertion
  app.post("/api/upload", (req, res) => {
    try {
      const { filename, fileType, base64, title, description, category } = req.body;

      if (!base64 || !title || !filename || !fileType) {
        return res.status(400).json({ success: false, error: "Missing required fields" });
      }

      // Parse the base64 string
      const matches = base64.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      let buffer: Buffer;
      let actualFileType = fileType;

      if (matches && matches.length === 3) {
        actualFileType = matches[1];
        buffer = Buffer.from(matches[2], "base64");
      } else {
        // Fallback if the data is raw base64
        buffer = Buffer.from(base64, "base64");
      }

      // Generate a unique filename to prevent collisions
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
      const cleanFilename = filename.replace(/[^a-zA-Z0-9.\-_]/g, "_");
      const savedFilename = `${uniqueSuffix}-${cleanFilename}`;
      const filePath = path.join(uploadsDir, savedFilename);

      // Write file to disk
      fs.writeFileSync(filePath, buffer);

      // Create a new media item record
      const relativeUrl = `/uploads/${savedFilename}`;
      const newItem = {
        id: `media-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        title,
        description: description || "",
        category: category || "Cinematic Reel",
        filename: savedFilename,
        fileType: actualFileType,
        url: relativeUrl,
        timestamp: new Date().toLocaleDateString(undefined, {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
      };

      const currentItems = getMediaItems();
      currentItems.unshift(newItem); // Add to the beginning of the list
      saveMediaItems(currentItems);

      res.json({ success: true, item: newItem });
    } catch (err: any) {
      console.error("Upload error:", err);
      res.status(500).json({ success: false, error: err.message || "Failed to process upload" });
    }
  });

  // DELETE /api/media/:id - Delete a media item and its corresponding file
  app.delete("/api/media/:id", (req, res) => {
    try {
      const { id } = req.params;
      const currentItems = getMediaItems();
      const itemToDelete = currentItems.find((item) => item.id === id);

      if (!itemToDelete) {
        return res.status(404).json({ success: false, error: "Media item not found" });
      }

      // Delete file from disk if it exists
      const filePath = path.join(uploadsDir, itemToDelete.filename);
      if (fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch (err) {
          console.error("Error deleting file from disk:", err);
        }
      }

      // Save filtered array
      const remainingItems = currentItems.filter((item) => item.id !== id);
      saveMediaItems(remainingItems);

      res.json({ success: true });
    } catch (err: any) {
      console.error("Delete error:", err);
      res.status(500).json({ success: false, error: err.message || "Failed to delete item" });
    }
  });

  // POST /api/send-proposal - Transmit blueprint proposal via email to owner
  app.post("/api/send-proposal", async (req, res) => {
    try {
      const { name, email, brandName, projectType, budgetRange, message, addOns } = req.body;

      if (!name || !email || !message) {
        return res.status(400).json({ success: false, error: "Name, email, and message are required." });
      }

      const smtpHost = process.env.SMTP_HOST;
      const smtpPort = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT) : 465;
      const smtpUser = process.env.SMTP_USER;
      const smtpPass = process.env.SMTP_PASS;
      const smtpFrom = process.env.SMTP_FROM || smtpUser || "no-reply@mumbaiedit.com";

      const targetEmail = "aimbchavan@gmail.com";

      let sentRealEmail = false;
      let configWarning = "";

      const emailSubject = `🚀 New Blueprint Proposal from ${name} (${brandName || "No Brand"})`;
      const emailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 8px; background-color: #f9f9f9; color: #333;">
          <h2 style="color: #E50914; border-bottom: 2px solid #E50914; padding-bottom: 10px; margin-top: 0;">MUMBAI EDIT BLUEPRINT PROPOSAL</h2>
          <p>You have received a new project configuration and inquiry!</p>
          
          <table style="width: 100%; border-collapse: collapse; margin: 20px 0;">
            <tr style="background-color: #f2f2f2;">
              <th style="text-align: left; padding: 8px; border: 1px solid #ddd; width: 30%;">Field</th>
              <th style="text-align: left; padding: 8px; border: 1px solid #ddd;">Details</th>
            </tr>
            <tr>
              <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Name</td>
              <td style="padding: 8px; border: 1px solid #ddd;">${name}</td>
            </tr>
            <tr>
              <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Client Email</td>
              <td style="padding: 8px; border: 1px solid #ddd;"><a href="mailto:${email}">${email}</a></td>
            </tr>
            <tr>
              <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Brand Name</td>
              <td style="padding: 8px; border: 1px solid #ddd;">${brandName || "N/A"}</td>
            </tr>
            <tr>
              <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Project Format</td>
              <td style="padding: 8px; border: 1px solid #ddd; text-transform: uppercase;">${projectType}</td>
            </tr>
            <tr>
              <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Estimated Budget</td>
              <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold; color: #E50914;">${budgetRange}</td>
            </tr>
            <tr>
              <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Add-ons</td>
              <td style="padding: 8px; border: 1px solid #ddd;">${addOns && addOns.length > 0 ? addOns.join(", ") : "None"}</td>
            </tr>
          </table>
          
          <div style="margin-top: 20px; padding: 15px; background-color: #fff; border-left: 4px solid #E50914;">
            <h3 style="margin-top: 0; color: #333;">Project Brief & Message:</h3>
            <p style="white-space: pre-wrap; color: #555; line-height: 1.6;">${message}</p>
          </div>
          
          <p style="font-size: 11px; color: #999; text-align: center; margin-top: 30px; border-top: 1px solid #eee; padding-top: 15px;">
            Sent automatically by Mumbai Edit Portfolio Server.
          </p>
        </div>
      `;

      if (smtpHost && smtpUser && smtpPass) {
        try {
          const transporter = nodemailer.createTransport({
            host: smtpHost,
            port: smtpPort,
            secure: smtpPort === 465,
            auth: {
              user: smtpUser,
              pass: smtpPass,
            },
            timeout: 8000
          } as any);

          await transporter.sendMail({
            from: smtpFrom,
            to: targetEmail,
            subject: emailSubject,
            html: emailHtml,
            replyTo: email,
          });

          sentRealEmail = true;
          console.log(`Successfully dispatched real proposal email to ${targetEmail}`);
        } catch (mailErr: any) {
          console.error("Error dispatching email via SMTP:", mailErr);
          configWarning = `SMTP dispatch failed: ${mailErr.message}. Falling back to simulation mode. Please check your SMTP host, port, user and pass credentials in your Settings.`;
        }
      } else {
        configWarning = "No SMTP credentials configured. To enable real live emails, please set SMTP_HOST, SMTP_USER, and SMTP_PASS variables in the applet settings.";
        console.warn(configWarning);
      }

      res.json({
        success: true,
        sentRealEmail,
        configWarning,
        message: sentRealEmail
          ? `Successfully transmitted proposal to ${targetEmail} via configured SMTP.`
          : `Proposal simulated successfully (Email target: ${targetEmail}). Note: ${configWarning}`,
      });
    } catch (err: any) {
      console.error("Send proposal endpoint error:", err);
      res.status(500).json({ success: false, error: err.message || "Failed to transmit blueprint proposal." });
    }
  });

  // --- Vite & Production Serving ---

  if (process.env.NODE_ENV !== "production") {
    // Mount Vite dev server in middleware mode
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
    console.log("Vite development middleware mounted.");
  } else {
    // Serve static compiled assets in production
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
    console.log("Serving compiled assets from dist/ folder.");
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server is running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Error starting full-stack server:", err);
});
