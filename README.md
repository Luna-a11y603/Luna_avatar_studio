# Luna Avatar Studio

**1 枚の透過イラストを、まばたき・視線・口パク・髪揺れで動かす**、ブラウザで動くアバタースタジオです。

![見本キャラ Luna の表情](docs/expressions.png)

> **Live2D ではありません。** 1 枚の絵を変形させて Live2D 風に動かしているだけです。Live2D 社の製品・SDK・ファイル形式（moc3 など）は使っておらず、同社とは関係ありません。Live2D Cubism や VTube Studio 用のモデルは作れません。

- 絵は 1 枚で足ります。髪や体のパーツ分けはしません
- 閉じた目や開いた口は、同じ絵の目や口だけを描き替えて作ります。ChatGPT、Nano Banana、手描きなど、道具は問いません
- 仕組みとつまずいた点は [作り方](docs/HOW_IT_WORKS.md) にまとめました
- 触ったときのセリフは、同梱の [character-tap-lines](skills/character-tap-lines/SKILL.md) で作れます。口調を決めて、約 60 本のセリフと読み上げの指定を書き出します
- Muse のスペースに置いて、触ると話すようにする方法は [Muse での作り方](docs/MUSE_SPACE.md) にあります

## 動かしてみる

Python 3.12 以降と、WebGL2 に対応したブラウザを使います。見本を見るだけなら追加のインストールは不要です。

```bash
git clone https://github.com/Luna-a11y603/Luna_avatar_studio.git
```

```bash
cd Luna_avatar_studio && python3 server.py
```

http://127.0.0.1:8765/ を開くと見本キャラの Luna が動きます。マウスで視線が動き、左の「表情プリセット」で表情が変わります。

## できること

| したいこと | 操作 |
|---|---|
| 表情を変える | 「表情プリセット」 |
| 口パクを試す | 「口パク動作テスト（無音）」、または音声ファイルをドロップ |
| 声で話させる | OpenAI 互換の TTS を自分で用意し、下の方法で接続 |
| 目や口の位置・大きさを直す | 「表情・パーツ調整」（`/edit.html`） |
| 体の一部を柔らかく揺らす | 「物理揺れ編集」で範囲を塗り、「プレビュー」 |
| 配信に出す | 「OBS URL」をコピーし、OBS の「ブラウザ」ソースに貼る（背景は透過） |
| 録画する | 「動画録画」（MP4 か WebM。ブラウザの対応による） |

OBS に貼った画面は独立して動きます。まばたきなどの待機の動きは出ますが、スタジオ側で話させた声や表情には連動しません。設定を変えたら URL をコピーし直してください。

### TTS につなぐ

```bash
python3 server.py --tts-endpoint http://127.0.0.1:8000/v1/audio/speech
```

URL は自分の TTS のものに変えます。起動時に許可した接続先にだけ送信します。TTS は付属しません。

## 自分のキャラを動かす

エージェント（Claude Code、Codex など）を使うなら、このリポジトリを開いて「この絵でアバターを作って」と頼めます。手順は [AGENTS.md](AGENTS.md) にあります。手作業の流れは次のとおりです。

### 1. 準備

[uv](https://docs.astral.sh/uv/) を使う例です。

```bash
uv venv --python 3.12 && uv pip install -r requirements.txt
```

### 2. 絵を置く

`work/models/<絵の名前>/original.png` に置きます。使えるのは次のような絵です。

- 背景が本当に透明な PNG（市松模様が描かれただけの絵は使えません）
- 1 人だけが写っていて、両目と口が見える
- 自分で描いたか、利用の許可がある絵

### 3. 目と口の場所を決める

サーバーを起動して http://127.0.0.1:8765/landmarks.html を開き、絵を選んで、目と口の左右の端を 6 点クリックします。仮の範囲ができるので、まつ毛・瞳・口に合わせて点を動かし、「設計 JSON を書き出す」で `models/<id>.json` に保存します。

### 4. 表情の素材を作る

```bash
.venv/bin/python scripts/make_kit.py models/<id>.json
```

`work/models/<絵の名前>/kit/` に、顔の画像 `face.png` と指示文 `PROMPTS.md` ができます。`face.png` を画像生成に渡し、**編集**で 1 枚ずつ作って `materials/face/` に保存します。

| ファイル名 | 中身 |
|---|---|
| `eyes_half` / `eyes_closed` / `eyes_happy` | 半目 / 閉じ目 / 笑顔の目 |
| `mouth_a` / `mouth_o` / `mouth_smile` | 「あ」/「お」/ 笑顔の口 |

一部だけでも動きます。ない表情は簡単な線で描かれます。目や口だけを切り抜いた透明な画像は `materials/parts/` に置きます。`eyes_half` を使うときは、`eyes_closed` も `materials/face/` に必要です。

### 5. 組み立てる

```bash
.venv/bin/python scripts/build_avatar.py models/<id>.json
```

作り直すときは `--replace` を付けます。できたら `/?model=<id>` で開き、`/check-hair.html?model=<id>` の画像も見てください。`PASS` は描画エラーがないという意味で、見た目の良し悪しは判定しません。

細かい調整は `/edit.html?model=<id>` でできます。合わない表情は「使う表情」から外せます。設定はブラウザに保存されます。書き出した JSON を `web/profiles/<id>.json` に置くと、モデルの初期設定になります。

## うまくいかないとき

| 症状 | 直し方 |
|---|---|
| ビルドが「元の顔と重なりません」で止まる | 顔の位置や大きさが変わっています。「編集」で作り直します |
| 開いた口が大きすぎる | 指示に「今の口と同じくらいの幅」と足して作り直すか、調整画面で縮めます |
| 唇が厚い | 設計の `mouth.lips` を 0〜1 で下げて（既定 0.5）、ビルドし直します |
| 前髪が目に重なって崩れる | `eyes_half`・`eyes_closed`・`eyes_happy` を前髪ごと編集した絵で用意します |
| 403 になる | `127.0.0.1` で開きます。別の名前を使うなら `--allow-host <名前>` を付けます |

横顔、片目が隠れた絵、複数人の絵には向きません。

サーバーにログイン機能はありません。インターネットに直接公開しないでください。

## 絵の扱い

`work/` は Git に入りません。ただし、ビルドした `assets/models/<id>/` には絵が含まれます。このリポジトリを複製して自分のモデルを公開するときは、公開してよい絵か確かめてください。`kit/face.png` を外部の生成サービスに渡すと、絵はそこへ送られます。

## テスト

```bash
.venv/bin/python -m unittest tests/test_server.py tests/test_materials.py tests/test_build.py tests/test_lines.py
```

```bash
node tests/fluid.mjs
```

サーバーを起動した状態で、Google Chrome を使う画面のテストもあります。

```bash
uv run --no-project --with playwright python tests/editor.py
```

## ライセンス

作者: [Luna-a11y603](https://github.com/Luna-a11y603)（X: [@Luna_AIart_](https://x.com/Luna_AIart_)）

**商用利用はできません。** プログラムは [PolyForm Noncommercial 1.0.0](LICENSE.md) で、非営利なら使用・改変・再配布ができます。ソースは公開していますが、いわゆるオープンソースライセンスではありません。

再配布や改変版の公開では、`LICENSE.md` と `NOTICE.md`（作者表記の `Required Notice` の行を含む）を必ず付けてください。**作者表記を消して、自作として配ることはできません。** 改変した場合は、このリポジトリを元にしたことと、変えた点を書いてもらえると助かります。

見本キャラの絵は別の条件で、このツールの見本としてのみ使えます。詳しくは [NOTICE.md](NOTICE.md) を見てください。
