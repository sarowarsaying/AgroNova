const PDFDocument = require("pdfkit");
const { getFirestore } = require("firebase-admin/firestore");

function registerReportRoutes(app, firebaseAuth) {
  const db = getFirestore();

  async function verifyReportToken(req, res, next) {
    try {
      const authorization = req.headers.authorization || "";

      if (!authorization.startsWith("Bearer ")) {
        return res.status(401).json({
          success: false,
          error: "Authentication required.",
        });
      }

      const token = authorization.substring(7).trim();

      if (!token) {
        return res.status(401).json({
          success: false,
          error: "Authentication token is missing.",
        });
      }

      req.user = await firebaseAuth.verifyIdToken(token, true);
      next();
    } catch (error) {
      console.error("REPORT AUTH ERROR:", error.code || error.message);

      return res.status(401).json({
        success: false,
        error: "Invalid or expired authentication token.",
      });
    }
  }

  function safeText(value, fallback = "Not provided") {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }

    if (typeof value === "number") {
      return String(value);
    }

    if (Array.isArray(value)) {
      return value.map(item => safeText(item, "")).filter(Boolean).join(", ") || fallback;
    }

    return fallback;
  }

  function formatDate(timestamp) {
    try {
      if (timestamp && typeof timestamp.toDate === "function") {
        return timestamp.toDate().toLocaleString("en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        });
      }

      return "Date unavailable";
    } catch {
      return "Date unavailable";
    }
  }

  app.get("/api/reports/my-problems", verifyReportToken, async (req, res) => {
    try {
      // UID always comes from the verified Firebase token.
      const uid = req.user.uid;

      const [userSnapshot, problemsSnapshot] = await Promise.all([
        db.collection("users").doc(uid).get(),
        db.collection("problems")
          .where("userId", "==", uid)
          .limit(500)
          .get(),
      ]);

      const user = userSnapshot.exists ? userSnapshot.data() : {};

      const problems = problemsSnapshot.docs.map(document => ({
        ...document.data(),
        id: document.id,
      }));

      problems.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() || 0) -
          (a.createdAt?.toMillis?.() || 0)
      );

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="agronova-my-problem-history.pdf"'
      );
      res.setHeader("Cache-Control", "no-store");

      const pdf = new PDFDocument({
        size: "A4",
        margins: {
          top: 55,
          bottom: 60,
          left: 50,
          right: 50,
        },
        bufferPages: true,
        info: {
          Title: "AgroNova - My Problem History",
          Author: "AgroNova",
          Subject: "Agricultural Problem History Report",
        },
      });

      pdf.on("error", error => {
        console.error("PDF GENERATION ERROR:", error.message);

        if (!res.headersSent) {
          res.status(500).end();
        } else {
          res.destroy(error);
        }
      });

      pdf.pipe(res);

      // Running header for additional pages.
      pdf.on("pageAdded", () => {
        pdf
          .font("Helvetica")
          .fontSize(9)
          .fillColor("#168344")
          .text("AGRONOVA  |  MY PROBLEM HISTORY", 50, 28, {
            width: 495,
            align: "left",
            lineBreak: false,
          });

        pdf
          .strokeColor("#d8e8dc")
          .lineWidth(0.7)
          .moveTo(50, 45)
          .lineTo(545, 45)
          .stroke();

        pdf.y = 58;
      });

      // First page branding.
      pdf.rect(0, 0, 595.28, 112).fill("#126b38");

      pdf
        .font("Helvetica-Bold")
        .fontSize(27)
        .fillColor("#ffffff")
        .text("AgroNova", 50, 27);

      pdf
        .font("Helvetica")
        .fontSize(12)
        .fillColor("#e5f5e9")
        .text("AI-Powered Agricultural Support", 50, 63);

      pdf
        .font("Helvetica-Bold")
        .fontSize(11)
        .fillColor("#ffffff")
        .text("MY PROBLEM HISTORY REPORT", 50, 88);

      pdf.y = 135;

      // Farmer information.
      pdf
        .font("Helvetica-Bold")
        .fontSize(13)
        .fillColor("#168344")
        .text("FARMER INFORMATION");

      pdf.moveDown(0.6);

      const information = [
        ["Name", safeText(user.name || user.username)],
        ["Username", safeText(user.username, "Not set")],
        ["Email", safeText(req.user.email, "Not available")],
        ["Total reported problems", String(problems.length)],
        ["Report generated", new Date().toLocaleString("en-GB")],
      ];

      information.forEach(([label, value]) => {
        pdf
          .font("Helvetica-Bold")
          .fontSize(9)
          .fillColor("#555555")
          .text(`${label}: `, { continued: true });

        pdf
          .font("Helvetica")
          .fontSize(9)
          .fillColor("#222222")
          .text(value);
      });

      pdf.moveDown(1);

      pdf
        .strokeColor("#168344")
        .lineWidth(1)
        .moveTo(50, pdf.y)
        .lineTo(545, pdf.y)
        .stroke();

      pdf.moveDown(1);

      pdf
        .font("Helvetica-Bold")
        .fontSize(14)
        .fillColor("#168344")
        .text("REPORTED AGRICULTURAL PROBLEMS");

      pdf.moveDown(0.7);

      if (problems.length === 0) {
        pdf
          .font("Helvetica")
          .fontSize(11)
          .fillColor("#666666")
          .text("No problems have been reported from this account yet.");
      }

      problems.forEach((problem, index) => {
        // Start a fresh page before a new problem when space is limited.
        if (pdf.y > 680) {
          pdf.addPage();
        }

        pdf.moveDown(0.4);

        pdf
          .font("Helvetica-Bold")
          .fontSize(12)
          .fillColor("#126b38")
          .text(`${index + 1}. ${safeText(problem.title)}`);

        pdf.moveDown(0.4);

        const metadata = [
          ["Report ID", problem.id],
          ["Category", safeText(problem.category)],
          ["Type / Crop", safeText(problem.type || problem.cropName)],
          ["Submitted", formatDate(problem.createdAt)],
        ];

        metadata.forEach(([label, value]) => {
          pdf
            .font("Helvetica-Bold")
            .fontSize(8.5)
            .fillColor("#666666")
            .text(`${label}: `, { continued: true });

          pdf
            .font("Helvetica")
            .fontSize(8.5)
            .fillColor("#333333")
            .text(String(value));
        });

        pdf.moveDown(0.45);

        pdf
          .font("Helvetica-Bold")
          .fontSize(9.5)
          .fillColor("#222222")
          .text("Description");

        pdf
          .font("Helvetica")
          .fontSize(9)
          .fillColor("#444444")
          .text(safeText(problem.description), {
            width: 495,
            lineGap: 2,
          });

        const analysis = problem.aiAnalysis;

        if (analysis && typeof analysis === "object") {
          const analysisFields = [
            ["Possible problem", analysis.possibleProblem],
            ["Likely causes", analysis.likelyCauses],
            ["Recommended next steps", analysis.recommendedNextSteps],
            ["Warning signs", analysis.warningSigns],
          ].filter(([, value]) => value !== undefined && value !== null && value !== "");

          if (analysisFields.length > 0) {
            pdf.moveDown(0.5);

            pdf
              .font("Helvetica-Bold")
              .fontSize(10)
              .fillColor("#168344")
              .text("AI ANALYSIS");

            analysisFields.forEach(([label, value]) => {
              pdf.moveDown(0.2);

              pdf
                .font("Helvetica-Bold")
                .fontSize(8.5)
                .fillColor("#555555")
                .text(`${label}: `, { continued: true });

              pdf
                .font("Helvetica")
                .fontSize(8.5)
                .fillColor("#444444")
                .text(safeText(value));
            });
          }
        }

        pdf.moveDown(0.8);

        pdf
          .strokeColor("#dce5df")
          .lineWidth(0.6)
          .moveTo(50, pdf.y)
          .lineTo(545, pdf.y)
          .stroke();

        pdf.moveDown(0.5);
      });

      // Page numbering.
      const pages = pdf.bufferedPageRange();

      for (let i = 0; i < pages.count; i++) {
        pdf.switchToPage(pages.start + i);

        const pageHeight = pdf.page.height;

        pdf
          .strokeColor("#dce5df")
          .lineWidth(0.5)
          .moveTo(50, pageHeight - 48)
          .lineTo(545, pageHeight - 48)
          .stroke();

        pdf
          .font("Helvetica")
          .fontSize(8)
          .fillColor("#888888")
          .text(
            "AgroNova | Personal Problem History Report",
            50,
            pageHeight - 35,
            {
              width: 300,
              lineBreak: false,
            }
          );

        pdf
          .font("Helvetica")
          .fontSize(8)
          .fillColor("#888888")
          .text(
            `Page ${i + 1} of ${pages.count}`,
            350,
            pageHeight - 35,
            {
              width: 195,
              align: "right",
              lineBreak: false,
            }
          );
      }

      pdf.end();
    } catch (error) {
      console.error("PROBLEM HISTORY REPORT ERROR:", error);

      if (!res.headersSent) {
        return res.status(500).json({
          success: false,
          error: "Unable to generate the problem history report.",
        });
      }

      res.destroy(error);
    }
  });
}

module.exports = { registerReportRoutes };
