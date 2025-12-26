from flask import Flask, request, jsonify
from flasgger import Swagger
import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path

app = Flask(__name__)
swagger = Swagger(app)

LOG_PATH = Path("logs") / "app.log"
LOG_PATH.parent.mkdir(parents=True, exist_ok=True)

logger = logging.getLogger("chemSVG")
logger.setLevel(logging.INFO)
logger.propagate = False
if not logger.handlers:
    handler = RotatingFileHandler(LOG_PATH, maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    formatter = logging.Formatter("%(asctime)s %(levelname)s %(message)s")
    handler.setFormatter(formatter)
    logger.addHandler(handler)

ALLOWED_ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173"}

@app.after_request
def _add_cors_headers(response):
    origin = request.headers.get('Origin')
    if origin in ALLOWED_ORIGINS:
        response.headers['Access-Control-Allow-Origin'] = origin
        response.headers['Vary'] = 'Origin'
        response.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
        response.headers['Access-Control-Allow-Headers'] = 'Content-Type'
    return response

FILE_PATH = r"Z:\ZXY\chemSVG\PGL_visualization\test_1.json"


@app.get("/api/file")
def get_file():
    """
    Get file path
    ---
    responses:
      200:
        description: File path list
        schema:
          type: array
          items:
            type: string
            example: Z:\\ZXY\\chemSVG\\PGL_visualization\\test_1.json
    """
    return jsonify([FILE_PATH])


def _normalize_item(item):
    if not isinstance(item, dict):
        return None
    return {
        "atom_map_num": item.get("atom_map_num"),
        "original_comments": item.get("original_comments"),
        "updated_comments": item.get("updated_comments"),
    }


def _extract_items(payload):
    if not isinstance(payload, dict):
        return None, None
    file_path = payload.get("file_path")
    items = payload.get("items")
    if items is None:
        items = payload.get("comments")
    if items is None:
        items = payload.get("data")
    return file_path, items


@app.post("/api/comments")
def post_comments():
    """
    Receive comments with file path
    ---
    parameters:
      - in: body
        name: body
        required: true
        schema:
          type: object
          required:
            - file_path
            - items
          properties:
            file_path:
              type: string
              example: Z:\\ZXY\\chemSVG\\PGL_visualization\\test_1.json
            items:
              type: array
              items:
                type: object
                properties:
                  atom_map_num:
                    type: integer
                    example: 1
                  original_comments:
                    type: string
                    example: foo
                  updated_comments:
                    type: string
                    example: bar
    responses:
      200:
        description: Echo with count
        schema:
          type: object
          properties:
            file_path:
              type: string
            received:
              type: integer
            items:
              type: array
              items:
                type: object
                properties:
                  atom_map_num:
                    type: integer
                  original_comments:
                    type: string
                  updated_comments:
                    type: string
      400:
        description: Invalid payload
        schema:
          type: object
          properties:
            error:
              type: string
    """
    payload = request.get_json(silent=True)
    logger.info("Received payload: %s", payload)
    file_path, items = _extract_items(payload)
    if not file_path or not isinstance(items, list):
        return jsonify({"error": "Expected object with file_path and items array"}), 400

    normalized = []
    for item in items:
        normalized_item = _normalize_item(item)
        if normalized_item is None:
            return jsonify({"error": "Invalid item in array"}), 400
        normalized.append(normalized_item)

    return jsonify({"file_path": file_path, "received": len(normalized), "items": normalized})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
