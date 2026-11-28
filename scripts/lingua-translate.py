import json
import os
import sys

import ctranslate2
import sentencepiece


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    # Native inference libraries on Windows accept relative ASCII paths reliably.
    os.chdir(sys.argv[1])
    text = json.load(sys.stdin)["text"]
    tokenizer = sentencepiece.SentencePieceProcessor(model_file="sentencepiece.model")
    translator = ctranslate2.Translator(
        "model", device="cpu", compute_type="int8", intra_threads=2
    )
    result = translator.translate_batch(
        [tokenizer.encode(text, out_type=str)],
        beam_size=4,
        max_decoding_length=320,
    )[0]
    translation = tokenizer.decode(result.hypotheses[0]).replace("▁", " ").strip()
    print(json.dumps({"translation": translation}, ensure_ascii=False))


if __name__ == "__main__":
    main()
