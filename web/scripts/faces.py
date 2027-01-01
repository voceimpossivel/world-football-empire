#!/usr/bin/env python3
"""Acha o rosto em cada foto baixada e grava o recorte em src/app/face-boxes.json (a lista só mostra foto que está ali).

Roda à mão quando chegam fotos novas: pip install opencv-python-headless
Modelo YuNet (licença MIT), não versionado:
  https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx
Uso: python3 scripts/faces.py <modelo.onnx> [pasta das fotos]
"""
import json
import os
import sys

import cv2

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'src', 'app', 'face-boxes.json')
SMALLEST = 40  # rosto com menos pontos que isso na origem vira borrão: fica a camisa
ZOOM = 1.7     # lado do recorte em relação ao rosto


def box(image, detector):
    """[largura da foto, esquerda, topo], em lados do recorte; None se não houver um rosto claro."""
    h, w = image.shape[:2]
    scale = min(1, 1280 / max(w, h))
    small = cv2.resize(image, None, fx=scale, fy=scale) if scale < 1 else image
    detector.setInputSize((small.shape[1], small.shape[0]))
    found = detector.detect(small)[1]
    faces = sorted(([float(v) / scale for v in f[:4]] for f in found) if found is not None else [], key=lambda f: -f[2])
    # Dois rostos de tamanho parecido: não dá para saber qual é o atleta.
    if not faces or faces[0][2] < SMALLEST or (len(faces) > 1 and faces[1][2] > 0.6 * faces[0][2]):
        return None
    x, y, fw, fh = faces[0]
    side = min(max(fw, fh) * ZOOM, w, h)
    left = min(max(x + fw / 2 - side / 2, 0), w - side)
    top = min(max(y + fh / 2 - side / 2, 0), h - side)
    return [round(w / side, 3), round(left / side, 3), round(top / side, 3)]


def main():
    model = sys.argv[1]
    folder = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, '..', 'public', 'photos')
    detector = cv2.FaceDetectorYN.create(model, '', (320, 320), 0.7, 0.3, 50)
    try:
        with open(OUT, encoding='utf-8') as f:
            boxes = json.load(f)
    except FileNotFoundError:
        boxes = {}
    with open(os.path.join(HERE, '..', 'src', 'app', 'photos.json'), encoding='utf-8') as f:
        listed = {p['file'] for p in json.load(f)}
    boxes = {k: v for k, v in boxes.items() if k in listed}
    for name in sorted(listed & set(os.listdir(folder))):
        image = cv2.imread(os.path.join(folder, name))
        if image is None:
            continue
        found = box(image, detector)
        if found:
            boxes[name] = found
        else:
            boxes.pop(name, None)
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('{\n' + ',\n'.join(f'{json.dumps(k)}:{json.dumps(v, separators=(",", ":"))}' for k, v in sorted(boxes.items())) + '\n}\n')
    print(f'{len(boxes)} recortes')


if __name__ == '__main__':
    main()
