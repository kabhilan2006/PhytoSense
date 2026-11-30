/* PhytoSense AI - frontend connection for plant-photo analysis */
(() => {
  const $ = (id) => document.getElementById(id);
  const plantCamera = $("plantCamera");
  const plantFile = $("plantFile");
  const previewWrap = $("plantPreviewWrap");
  const preview = $("plantPreview");
  const analyzePlant = $("analyzePlant");
  const plantResult = $("plantResult");
  const apiUrlInput = $("apiUrl");
  const connectionStatus = $("connectionStatus");
  let selectedPlantFile = null;
  let previewObjectUrl = null;
  let recorder = null;
  let recordedChunks = [];
  let recordedAudioFile = null;
  let recordingTimer = null;
  let recordingSeconds = 0;

  function showToast(message) {
    const toast = $("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    window.setTimeout(() => toast.classList.remove("show"), 3000);
  }

  function backendUrl() {
    return (apiUrlInput.value || "").trim().replace(/\/+$/, "");
  }

  function setStatus(message) {
    if (connectionStatus) connectionStatus.textContent = message;
  }

  // Tabs
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((item) => {
        item.classList.toggle("active", item === tab);
        item.setAttribute("aria-selected", item === tab ? "true" : "false");
      });
      document.querySelectorAll(".panel").forEach((panel) => {
        panel.classList.toggle("active", panel.id === tab.dataset.panel);
      });
    });
  });

  // Backend connection setting
  $("settingsToggle")?.addEventListener("click", () => {
    $("settingsBody")?.classList.toggle("hidden");
  });

  const savedUrl = localStorage.getItem("phytosense_backend_url");
  if (savedUrl && apiUrlInput) apiUrlInput.value = savedUrl;

  $("saveApiUrl")?.addEventListener("click", () => {
    const url = backendUrl();
    if (!url || !/^https?:\/\//i.test(url)) {
      setStatus("Please enter your backend URL beginning with https://");
      return;
    }
    localStorage.setItem("phytosense_backend_url", url);
    setStatus("Backend URL saved on this device. You can now test the connection.");
    showToast("Backend connection URL saved");
  });

  $("testApiUrl")?.addEventListener("click", async () => {
    const url = backendUrl();
    if (!url) {
      setStatus("Enter your deployed backend URL first.");
      return;
    }
    setStatus("Testing backend connection...");
    try {
      const response = await fetch(url + "/health");
      const data = await response.json();
      if (!response.ok || data.status !== "connected") throw new Error("Backend did not return a healthy status.");
      setStatus("Connected successfully. Plant photo analysis is ready.");
      showToast("Backend connected!");
    } catch (error) {
      setStatus("Connection failed: " + error.message + ". Check the URL and make sure the backend is deployed.");
    }
  });

  function usePlantFile(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Please choose an image file.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast("Please choose an image smaller than 10 MB.");
      return;
    }
    selectedPlantFile = file;
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = URL.createObjectURL(file);
    preview.src = previewObjectUrl;
    previewWrap.classList.remove("hidden");
    analyzePlant.disabled = false;
    plantResult.classList.add("hidden");
    plantResult.textContent = "";
  }

  plantCamera?.addEventListener("change", () => usePlantFile(plantCamera.files[0]));
  plantFile?.addEventListener("change", () => usePlantFile(plantFile.files[0]));

  $("removePlant")?.addEventListener("click", () => {
    selectedPlantFile = null;
    plantCamera.value = "";
    plantFile.value = "";
    preview.src = "";
    previewWrap.classList.add("hidden");
    analyzePlant.disabled = true;
    plantResult.classList.add("hidden");
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  });

  // Plant image -> backend -> Gemini
  analyzePlant?.addEventListener("click", async () => {
    const url = backendUrl();
    if (!selectedPlantFile) {
      showToast("Take or choose a plant photo first.");
      return;
    }
    if (!url) {
      setStatus("Add your deployed backend URL in Connect cloud AI backend.");
      $("settingsBody")?.classList.remove("hidden");
      showToast("Connect the backend first.");
      return;
    }

    const formData = new FormData();
    formData.append("image", selectedPlantFile, selectedPlantFile.name);
    formData.append("crop", $("cropType").value);

    analyzePlant.disabled = true;
    analyzePlant.textContent = "Analysing plant...";
    plantResult.classList.remove("hidden");
    plantResult.textContent = "🌿 Sending your photo to the AI. This may take a few moments...";

    try {
      const response = await fetch(url + "/analyse-plant", {
        method: "POST",
        body: formData
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || data.detail || `Analysis service error (${response.status})`);
      }
      // textContent is used deliberately so model output is displayed safely as text.
      plantResult.textContent = data.analysis;
      plantResult.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (error) {
      plantResult.textContent = "We couldn't analyse this photo.\n\n" + error.message +
        "\n\nPlease check your internet connection and backend URL, then try again.";
    } finally {
      analyzePlant.disabled = false;
      analyzePlant.innerHTML = 'Analyze plant <span>→</span>';
    }
  });

  // Audio upload and recording preview are enabled, but audio AI is not configured.
  $("audioFile")?.addEventListener("change", (event) => {
    const file = event.target.files[0];
    if (!file) return;
    recordedAudioFile = file;
    $("audioName").textContent = file.name;
    $("audioName").classList.remove("hidden");
    $("audioPreview").src = URL.createObjectURL(file);
    $("audioPreview").classList.remove("hidden");
    $("analyzeSound").disabled = false;
    $("soundResult").classList.add("hidden");
  });

  $("recordBtn")?.addEventListener("click", async () => {
    if (recorder && recorder.state === "recording") {
      recorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      showToast("Audio recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (event.data.size) recordedChunks.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunks, { type: recorder.mimeType || "audio/webm" });
        recordedAudioFile = new File([blob], "field-recording.webm", { type: blob.type });
        $("audioPreview").src = URL.createObjectURL(blob);
        $("audioPreview").classList.remove("hidden");
        $("audioName").textContent = "field-recording.webm";
        $("audioName").classList.remove("hidden");
        $("analyzeSound").disabled = false;
        stream.getTracks().forEach((track) => track.stop());
        $("recordState").textContent = "Recording ready";
        $("recordBtn").textContent = "Record again";
        $("micOrb").textContent = "🎧";
        if (recordingTimer) clearInterval(recordingTimer);
      };
      recorder.start();
      recordingSeconds = 0;
      $("recordState").textContent = "Recording...";
      $("recordBtn").textContent = "Stop recording";
      $("micOrb").textContent = "🔴";
      recordingTimer = setInterval(() => {
        recordingSeconds += 1;
        $("recordTimer").textContent = `${recordingSeconds}s / 20s`;
        if (recordingSeconds >= 20 && recorder?.state === "recording") recorder.stop();
      }, 1000);
    } catch (error) {
      showToast("Microphone permission was not granted.");
    }
  });

  $("analyzeSound")?.addEventListener("click", () => {
    const result = $("soundResult");
    result.classList.remove("hidden");
    result.textContent = "Audio recording and upload are ready, but insect-sound AI has not been connected yet. The current Gemini integration analyses plant photographs only.";
  });
})();
