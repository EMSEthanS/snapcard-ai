const apiKeyInput = document.getElementById("api-key");
const saveKeyBtn = document.getElementById("save-key-btn");
const dropZone = document.getElementById("drop-zone");
const imageInput = document.getElementById("image-input");
const previewContainer = document.getElementById("preview-container");
const imagePreview = document.getElementById("image-preview");
const generateBtn = document.getElementById("generate-btn");
const resetBtn = document.getElementById("reset-btn");
const loader = document.getElementById("loader");
const flashcardSection = document.getElementById("flashcard-section");
const canvas = document.getElementById("flashcard-canvas");
const downloadBtn = document.getElementById("download-btn");

let base64Image = "";
let imageMimeType = "";
let loadedImageObj = null;

// Ordered list of multimodal models: if one hits a 503 high-demand spike, it automatically tries the next
const MODEL_FALLBACK_CHAIN = [
  "gemini-3.8-flash",
  "gemini-3.8-flash-lite",
  "gemini-3.0-flash"
];

// Load saved API key on startup
apiKeyInput.value = localStorage.getItem("gemini_api_key") || "";

saveKeyBtn.addEventListener("click", () => {
  localStorage.setItem("gemini_api_key", apiKeyInput.value.trim());
  alert("API key saved locally in your browser.");
});

// File Selection & Drag-and-Drop
dropZone.addEventListener("click", () => imageInput.click());

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.style.borderColor = "#5bc0be";
});

dropZone.addEventListener("dragleave", () => {
  dropZone.style.borderColor = "#3a506b";
});

dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length) {
    handleFile(e.dataTransfer.files[0]);
  }
});

imageInput.addEventListener("change", (e) => {
  if (e.target.files.length) {
    handleFile(e.target.files[0]);
  }
});

function handleFile(file) {
  if (!file.type.startsWith("image/")) {
    alert("Please upload a valid image file.");
    return;
  }

  imageMimeType = file.type;
  const reader = new FileReader();

  reader.onload = () => {
    imagePreview.src = reader.result;
    base64Image = reader.result.split(",")[1];

    const img = new Image();
    img.onload = () => {
      loadedImageObj = img;
    };
    img.src = reader.result;

    dropZone.classList.add("hidden");
    previewContainer.classList.remove("hidden");
    flashcardSection.classList.add("hidden");
  };

  reader.readAsDataURL(file);
}

// Reset UI
resetBtn.addEventListener("click", () => {
  base64Image = "";
  loadedImageObj = null;
  imageInput.value = "";
  previewContainer.classList.add("hidden");
  flashcardSection.classList.add("hidden");
  dropZone.classList.remove("hidden");
});

// Helper: Fetch with automatic retry + model fallback on 503/429 overload
async function generateWithFallback(apiKey, prompt) {
  let lastError = "All models are currently busy.";

  for (const model of MODEL_FALLBACK_CHAIN) {
    // Try each model up to 2 times before switching to the next model
    for (let attempt = 1; attempt <= 2; attempt++) {
      loader.textContent = `Analyzing picture (${model}, attempt ${attempt})...`;

      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    {
                      inline_data: {
                        mime_type: imageMimeType,
                        data: base64Image
                      }
                    }
                  ]
                }
              ],
              generationConfig: {
                response_mime_type: "application/json"
              }
            })
          }
        );

        const data = await response.json();

        if (response.ok) {
          return data.candidates[0].content.parts[0].text;
        }

        lastError = data.error?.message || `HTTP ${response.status}`;

        // If the error is NOT a temporary overload (e.g., invalid API key), stop immediately
        if (response.status === 400 || response.status === 401 || response.status === 403) {
          throw new Error(lastError);
        }

        // Wait 1.5 seconds before retrying a 503/429 overload
        await new Promise((res) => setTimeout(res, 1500));
      } catch (err) {
        if (err.message.includes("API key")) throw err;
        lastError = err.message;
      }
    }
  }

  throw new Error(lastError);
}

// Call Gemini Multimodal API
generateBtn.addEventListener("click", async () => {
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    alert("Please enter your Gemini API key first.");
    return;
  }

  loader.classList.remove("hidden");
  flashcardSection.classList.add("hidden");

  const prompt = `Analyze this image and generate a concise visual flashcard caption to be overlaid directly onto the picture.
Return ONLY valid JSON with two keys:
"title": A crisp 2-to-5 word subject heading.
"narration": A clear, informative 2-to-3 sentence quick-reference summary explaining what is pictured and its key takeaway.`;

  try {
    const rawText = await generateWithFallback(apiKey, prompt);
    const cardData = JSON.parse(rawText);

    renderOverlayOnImage(loadedImageObj, cardData.title, cardData.narration);

    loader.classList.add("hidden");
    flashcardSection.classList.remove("hidden");
  } catch (err) {
    loader.classList.add("hidden");
    alert(`Error: ${err.message}`);
  }
});

// Composite image + narrated text overlay on HTML5 Canvas
function renderOverlayOnImage(img, title, narration) {
  const ctx = canvas.getContext("2d");

  const targetWidth = Math.max(img.width, 800);
  const scale = targetWidth / img.width;
  const targetHeight = img.height * scale;

  canvas.width = targetWidth;
  canvas.height = targetHeight;

  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const padding = Math.round(targetWidth * 0.04);
  const titleSize = Math.round(targetWidth * 0.036);
  const bodySize = Math.round(targetWidth * 0.024);
  const lineHeight = Math.round(bodySize * 1.4);
  const maxTextWidth = targetWidth - padding * 2;

  ctx.font = `400 ${bodySize}px system-ui, -apple-system, sans-serif`;
  const wrappedLines = wrapText(ctx, narration, maxTextWidth);

  const overlayHeight =
    padding * 1.6 + titleSize + 12 + wrappedLines.length * lineHeight;
  const overlayY = targetHeight - overlayHeight;

  const gradient = ctx.createLinearGradient(0, overlayY - 30, 0, targetHeight);
  gradient.addColorStop(0, "rgba(11, 19, 43, 0)");
  gradient.addColorStop(0.2, "rgba(11, 19, 43, 0.88)");
  gradient.addColorStop(1, "rgba(11, 19, 43, 0.96)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, overlayY - 30, targetWidth, overlayHeight + 30);

  ctx.fillStyle = "#5bc0be";
  ctx.fillRect(padding, overlayY + padding * 0.5, 5, overlayHeight - padding);

  const textX = padding + 18;
  let cursorY = overlayY + padding * 0.5 + titleSize;
  ctx.font = `700 ${titleSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = "#5bc0be";
  ctx.fillText(title, textX, cursorY);

  cursorY += lineHeight + 4;
  ctx.font = `400 ${bodySize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = "#ffffff";

  wrappedLines.forEach((line) => {
    ctx.fillText(line, textX, cursorY);
    cursorY += lineHeight;
  });
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(" ");
  const lines = [];
  let currentLine = "";

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth - 20 && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

downloadBtn.addEventListener("click", () => {
  const link = document.createElement("a");
  link.download = "snapcard-flashcard.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
});
