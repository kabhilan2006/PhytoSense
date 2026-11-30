(() => {
  const $ = (id) => document.getElementById(id);
  const DEFAULT_BACKEND = "https://phytosense-uqim.onrender.com";
  const plantFile = $("plantFile");
  const plantCamera = $("plantCamera");
  const preview = $("plantPreview");
  const previewStage = $("previewStage");
  const analyzeButton = $("analyzePlant");
  const resultCard = $("plantResult");
  const resultContent = $("resultContent");
  const apiInput = $("apiUrl");
  let selectedFile = null;
  let previewUrl = null;
  let toastTimer = null;

  $("year").textContent = new Date().getFullYear();
  apiInput.value = localStorage.getItem("phytosense_backend_url") || DEFAULT_BACKEND;

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
  }
  function backendUrl() {
    return (apiInput.value || "").trim().replace(/\/+$/, "");
  }
  function setStatus(message, isError = false) {
    $("connectionStatus").textContent = message;
    $("connectionStatus").style.color = isError ? "#a34f43" : "";
  }
  function showModal() { $("settingsModal").hidden = false; }
  function hideModal() { $("settingsModal").hidden = true; }

  $("openSettings").addEventListener("click", showModal);
  $("closeSettings").addEventListener("click", hideModal);
  $("settingsModal").addEventListener("click", (e) => {
    if (e.target === $("settingsModal")) hideModal();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideModal(); });

  $("saveApiUrl").addEventListener("click", () => {
    const url = backendUrl();
    if (!/^https?:\/\/.+/i.test(url)) return setStatus("Enter a valid backend URL beginning with https://", true);
    localStorage.setItem("phytosense_backend_url", url);
    setStatus("Backend URL saved in this browser.");
    toast("Backend URL saved");
  });

  async function readResponse(response) {
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; }
    catch { data = { analysis: raw }; }
    if (!response.ok) {
      throw new Error(data.error || data.detail || data.message || `Backend error (${response.status})`);
    }
    if (data.success === false) {
      throw new Error(data.error || data.detail || data.message || "The backend could not analyze this image.");
    }
    return data;
  }

  $("testApiUrl").addEventListener("click", async () => {
    const url = backendUrl();
    if (!url) return setStatus("Enter your Render backend URL first.", true);
    setStatus("Checking backend connection…");
    try {
      const response = await fetch(url + "/health", { method: "GET" });
      const data = await readResponse(response);
      if (data.status !== "connected") throw new Error("The health endpoint did not report a connected status.");
      setStatus("Connected successfully. Plant-image analysis endpoint is ready.");
      toast("Backend connected");
    } catch (err) {
      setStatus(`${err.message}. Check that the Render service is running and allows this website through CORS.`, true);
    }
  });

  function selectImage(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast("Please choose an image file.");
    if (file.size > 10 * 1024 * 1024) return toast("Choose an image smaller than 10 MB.");
    selectedFile = file;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    preview.src = previewUrl;
    preview.hidden = false;
    previewStage.querySelector(".empty-preview").hidden = true;
    $("fileName").textContent = file.name;
    $("previewStatus").textContent = "IMAGE READY";
    $("removePlant").hidden = false;
    analyzeButton.disabled = false;
    resultCard.hidden = true;
  }
  plantFile.addEventListener("change", () => selectImage(plantFile.files[0]));
  plantCamera.addEventListener("change", () => selectImage(plantCamera.files[0]));
  $("browseBtn").addEventListener("click", () => plantFile.click());
  $("removePlant").addEventListener("click", () => {
    selectedFile = null;
    plantFile.value = "";
    plantCamera.value = "";
    preview.removeAttribute("src");
    preview.hidden = true;
    previewStage.querySelector(".empty-preview").hidden = false;
    $("fileName").textContent = "No file selected";
    $("previewStatus").textContent = "AWAITING IMAGE";
    $("removePlant").hidden = true;
    analyzeButton.disabled = true;
    resultCard.hidden = true;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  });

  const dropzone = $("dropzone");
  ["dragenter", "dragover"].forEach(type => dropzone.addEventListener(type, e => {
    e.preventDefault(); dropzone.classList.add("dragover");
  }));
  ["dragleave", "drop"].forEach(type => dropzone.addEventListener(type, e => {
    e.preventDefault(); dropzone.classList.remove("dragover");
  }));
  dropzone.addEventListener("drop", e => selectImage(e.dataTransfer.files[0]));

  document.querySelectorAll(".mode-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".mode-tab").forEach(t => {
        const active = t === tab;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      $("plantPanel").classList.toggle("active", tab.dataset.mode === "plant");
      $("audioPanel").classList.toggle("active", tab.dataset.mode === "audio");
    });
  });

  analyzeButton.addEventListener("click", async () => {
    if (!selectedFile) return toast("Choose a plant photo first.");
    const url = backendUrl();
    if (!url) { showModal(); return setStatus("Add your Render backend URL.", true); }

    const form = new FormData();
    // Matches the existing PhytoSense frontend contract: multipart field "image" + "crop".
    form.append("image", selectedFile, selectedFile.name);
    form.append("crop", $("cropType").value);

    analyzeButton.disabled = true;
    analyzeButton.innerHTML = '<span class="spinner"></span> Analyzing…';
    resultCard.hidden = false;
    resultContent.textContent = "Your image is being sent to PhytoSense AI. This may take a little while.";
    resultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });

    try {
      // The deployed backend contract previously identified for this project uses POST /analyze-image.
      const response = await fetch(url + "/analyze-image", { method: "POST", body: form });
      const data = await readResponse(response);
      const analysis = data.analysis || data.result || data.message;
      if (typeof analysis === "string" && analysis.trim()) {
        resultContent.textContent = analysis;
      } else if (data.title || data.summary) {
        resultContent.textContent = [data.title, data.summary, data.details].filter(Boolean).join("\n\n");
      } else {
        throw new Error("The backend responded, but its JSON did not contain an analysis field.");
      }
      $("previewStatus").textContent = "SCAN COMPLETE";
    } catch (err) {
      resultContent.textContent = `We couldn't complete the scan.\n\n${err.message}\n\nCheck the backend connection and try again. If the error mentions CORS, the backend must allow this website's origin.`;
      $("previewStatus").textContent = "SCAN FAILED";
    } finally {
      analyzeButton.disabled = !selectedFile;
      analyzeButton.innerHTML = 'Analyze plant <span>↗</span>';
    }
  });
})();