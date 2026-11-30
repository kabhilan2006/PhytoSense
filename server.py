import os
import base64
import requests
from flask import Flask, request, jsonify
from flask_cors import CORS

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024

# Restrict this to your deployed website origin after deployment.
# Example: https://your-site.pages.dev
allowed_origin = os.environ.get("FRONTEND_ORIGIN", "*")
CORS(app, resources={r"/*": {"origins": allowed_origin}})

NVIDIA_API_KEY = os.environ.get("NVIDIA_API_KEY")
NVIDIA_MODEL = os.environ.get("NVIDIA_MODEL", "meta/llama-3.2-90b-vision-instruct")
NVIDIA_API_URL = os.environ.get(
    "NVIDIA_API_URL",
    "https://integrate.api.nvidia.com/v1/chat/completions",
)


@app.get("/health")
def health():
    return jsonify({
        "status": "connected",
        "service": "PhytoSense AI plant analysis",
        "provider": "nvidia",
        "model": NVIDIA_MODEL,
    })


@app.post("/analyze-plant")
@app.post("/analyse-plant")
@app.post("/analyze-image")
def analyse_plant():
    if not NVIDIA_API_KEY:
        return jsonify({
            "success": False,
            "error": "The NVIDIA API key has not been configured on the backend.",
        }), 500

    image = request.files.get("image")
    crop = request.form.get("crop", "unknown")

    if image is None:
        return jsonify({"success": False, "error": "No plant image was received."}), 400

    mime_type = image.mimetype or ""
    allowed_types = {"image/jpeg", "image/png", "image/webp"}
    if mime_type not in allowed_types:
        return jsonify({"success": False, "error": "Please upload a JPG, PNG or WebP image."}), 400

    image_bytes = image.read()
    if not image_bytes:
        return jsonify({"success": False, "error": "The uploaded image is empty."}), 400
    if len(image_bytes) > 10 * 1024 * 1024:
        return jsonify({"success": False, "error": "The image must be 10 MB or smaller."}), 413

    encoded_image = base64.b64encode(image_bytes).decode("utf-8")

    prompt = f"""
You are PhytoSense AI, an agricultural plant-health screening assistant.
The user selected this crop: {crop}.

Carefully inspect the attached photograph. Analyse only what is visible.
Return a clear report using these headings:

OVERALL STATUS
Choose one: Appears healthy / Possible health problem / Unable to determine.

CROP IDENTIFICATION
Identify the crop if reasonably possible. If uncertain, say so.

VISIBLE OBSERVATIONS
Describe visible colour changes, spots, holes, wilting, curling, mould-like growth,
discolouration or other observable symptoms. Do not invent symptoms.

POSSIBLE CAUSES
List up to three plausible diseases, pests or nutrient/environmental problems.
For each, explain which visible evidence supports it and what else would need checking.
If no clear problem is visible, say that.

CONFIDENCE
Choose Low, Medium or High and explain briefly. This is a visual estimate,
not a validated probability.

RECOMMENDED NEXT STEPS
Give cautious, practical steps such as checking both sides of leaves, inspecting
nearby plants, reviewing watering/drainage and consulting a local agricultural
extension officer. Do not prescribe pesticides or chemical dosages.

LIMITATIONS
Explain that a photo cannot confirm a diagnosis and that lighting, image quality,
plant age and symptoms on other parts of the plant can affect the result.

Be helpful and concise. Never claim laboratory certainty. If the image does not
show a plant or is too unclear, state that a reliable assessment is not possible.
"""

    payload = {
        "model": NVIDIA_MODEL,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:{mime_type};base64,{encoded_image}"
                        },
                    },
                ],
            }
        ],
        "temperature": 0.2,
        "top_p": 0.7,
        "max_tokens": 1200,
        "stream": False,
    }

    try:
        response = requests.post(
            NVIDIA_API_URL,
            headers={
                "Authorization": f"Bearer {NVIDIA_API_KEY}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            json=payload,
            timeout=90,
        )

        if not response.ok:
            details = "NVIDIA API request failed."
            try:
                err_json = response.json()
                if isinstance(err_json.get("error"), dict):
                    details = err_json["error"].get("message") or details
                elif isinstance(err_json.get("error"), str):
                    details = err_json["error"]
                elif err_json.get("detail"):
                    details = str(err_json["detail"])
                elif err_json.get("title"):
                    details = str(err_json["title"])
            except ValueError:
                pass
            return jsonify({"success": False, "error": details}), response.status_code

        data = response.json()
        choices = data.get("choices", [])
        if not choices:
            return jsonify({
                "success": False,
                "error": "The AI did not return an analysis. Try a clearer photo.",
            }), 502

        message = choices[0].get("message", {})
        content = message.get("content", "")
        if isinstance(content, list):
            result_text = "\n".join(
                part.get("text", "")
                for part in content
                if isinstance(part, dict) and part.get("text")
            ).strip()
        else:
            result_text = str(content or "").strip()

        if not result_text:
            return jsonify({
                "success": False,
                "error": "The AI returned an empty analysis. Please try again.",
            }), 502

        return jsonify({"success": True, "analysis": result_text})

    except requests.Timeout:
        return jsonify({
            "success": False,
            "error": "The AI request took too long. Please try again.",
        }), 504
    except requests.RequestException:
        return jsonify({
            "success": False,
            "error": "Could not reach the AI service. Check the backend internet connection.",
        }), 502


@app.errorhandler(413)
def too_large(_error):
    return jsonify({
        "success": False,
        "error": "The uploaded image is too large. Maximum size is 10 MB.",
    }), 413


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port)
