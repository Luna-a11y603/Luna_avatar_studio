# Luna Avatar Studio

**1 枚のイラスト（透過・背景あり両対応）を、まばたき・視線・2.5D 首振り・口パク・2 段髪揺れで動かす**、ブラウザで動くアバタースタジオです。

![見本キャラ Luna の表情](docs/expressions.png)

> **Live2D ではありません。** 1 枚の絵を変形させて Live2D 風に動かしているだけです。Live2D 社の製品・SDK・ファイル形式（moc3 など）は使っておらず、同社とは関係ありません。Live2D Cubism や VTube Studio 用のモデルは作れません。

- 絵は 1 枚で足ります。髪や体のパーツ分けはしません
- 閉じた目や開いた口は、同じ絵の目や口だけを描き替えて作ります。ChatGPT、Nano Banana、手描きなど、道具は問いません
- 仕組みとつまずいた点は [作り方](docs/HOW_IT_WORKS.md) にまとめました
- 触ったときのセリフは、同梱の [character-tap-lines](skills/character-tap-lines/SKILL.md) で作れます。口調を決めて、約 60 本のセリフと読み上げの指定を書き出します
- **Muse のスペースで話せます。** 絵を 1 枚渡すだけで、Muse がキャラを動かし、会話・通話・触ったときの声まで作ります。手順は [Muse で話す](docs/MUSE_SPACE.md) にあります
- PC では、触ると話す[ホーム画面](#ホーム画面触ると喋る)と、手元の LLM との[会話](#会話する)も使えます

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
| 触ると喋る画面で見る | 「ホーム画面で動かす」（`/home.html`） |

OBS に貼った画面は独立して動きます。まばたきなどの待機の動きは出ますが、スタジオ側で話させた声や表情には連動しません。設定を変えたら URL をコピーし直してください。

### TTS につなぐ

```bash
python3 server.py --tts-endpoint http://127.0.0.1:8000/v1/audio/speech
```

URL は自分の TTS のものに変えます。起動時に許可した接続先にだけ送信します。TTS は付属しません。

## ホーム画面（触ると喋る）

http://127.0.0.1:8765/home.html を開くと、キャラが画面いっぱいに出て、触った場所ごとのセリフを話します。スマホの縦画面にも合わせています。

- **セリフ**: `lines/<モデルID>/lines.json` を読みます。作り方は `skills/character-tap-lines` です。見本は [Luna のセリフ](lines/pink-hoodie/lines.json) です。専用セリフがなくても、頭は笑顔、手はウィンク、肩は驚きで反応し、軽くうなずきます（端末の「動きを減らす」が有効な場合を除く）
- **声**: `lines/<モデルID>/voice/` に音声ファイルを置くと再生します。ファイルがないセリフは、字幕と口の動きだけになります。声は Git に入りません
- **反応**: 触るとタップ位置からハートのエフェクトが浮かびます。直近 5 本は繰り返しません。同じ場所を続けて触ると、回数に合ったセリフになります。90 秒触らないと 2 回まで話しかけ、しばらく放置するとうとうと居眠りします（触るとハッと起きます）。頭・髪をなでる、頬をむにっとつまんで引っ張る、スマホを振って揺らす操作にも対応し、イベント専用セリフ（`pet` / `cheek_pull` / `shake` / `wake`）も再生できます（スタジオ画面 `/` ではなく、この `/home.html` で動きます）
- **触れる場所**: 設定の「触れる場所を直す」（`/zones.html`）で調整します。楕円のドラッグ配置に加え、ホイールや 2 本指ピンチで最大 800% まで拡大し、**ブラシで塗る・消す**（楕円の上から削ることも可）編集に対応しています。別の端末でも使うときは、書き出したファイルを `lines/<モデルID>/zones.json` に置きます
- **揺れ**: 触れる場所に「胸」があれば、その上に左右の楕円を置いて、触ると [OpenOPPAI](https://openoppai.com/) の三層モデル（MIT）で柔らかく揺らします（押し込み・ドラッグ解放バウンドや、スマホのジャイロ傾き／振りにも対応）。設定の「揺れる範囲を塗る」（`/shake.html`）で拡大・パンしながら左右別々に塗り直せ、質感プリセットも選べます。別の端末や Muse のスペースでも使うときは、書き出したファイルを `web/shake/<モデルID>.json` に置きます。スタジオの「物理揺れ編集」（自動で揺れ続ける）とは別の設定です
- **背景とシーンモード**: 通常モデルでは時間帯に合わせた自動背景切替や、好きな画像の追加・削除ができます（ブラウザ内のみ保存）。さらに `scene` を持つ**背景ありシーンモデル（縦長・横長両対応）**では、キャラと背景が視差で立体的に動き、パーティクルも舞います。横長シーンは縦持ちスマホで自動で 90° 横画面へ切り替わり、縦長シーンは縦画面のまま表示されます

反応の計算は `web/reactions.js`、揺れは `web/shake.js`、頬むには `web/cheek.js`、シーン視差は `web/scene.js` にまとまっていて、画面に依存しません。Muse のスペースでも同じものを使っています。

## 会話する

ホーム画面の右上の吹き出しボタンから、文字で話しかけられます。返事は 1 文ずつ届き、表情を変えながら話します。次の 3 つを用意します。

1. **口調の資料**: `lines/<モデルID>/口調とペルソナ.md`。`skills/character-tap-lines` で作れます。`lines.json` があれば、話し方の見本にも使います
2. **LLM**: OpenAI 互換のもの。`--llm-endpoint` で指定します。`llama-server` なら、英語混じりや空の返事を防ぐ形式の指定も自動で付きます。日本語ロールプレイ用の [edama-petit-0.1-31b-a3b-roleplay](https://huggingface.co/StudioYebisu-ship-it/edama-petit-0.1-31b-a3b-roleplay-ja-gguf)（`TQ2_0-Ternary`、約 10GB、Apache-2.0）は、Mac mini（M6、24GB）で最初の一文が 1 秒前後でした。`llama-server` には `--jinja --chat-template-kwargs '{"enable_thinking":false}'` を付けます。鍵が要るときは環境変数 `LLM_API_KEY` に入れます
3. **声（なくても可）**: [irodori-cpu](https://github.com/nyosegawa/irodori-cpu) と、声のファイル `work/voices/<モデルID>.voice.gguf`。自分で作った声か、本人の了承がある声だけを使ってください。声の作り方は irodori-cpu の説明にあります

```bash
irodori-cpu serve irodori-tts-v5-mf --low-memory --port 8790 --voices-dir work/voices
```

```bash
python3 server.py --port 8765 --llm-endpoint http://127.0.0.1:8080/v1/chat/completions --tts-endpoint http://127.0.0.1:8790/v1/audio/speech
```

会話と「覚えていること」は `work/chat/` に保存し、Git には入りません。どちらも画面の「履歴」から見て消せます。会話の文と口調の資料は、指定した LLM にだけ送ります。外部のサービスを指定すると、そこへ送られます。

### 声で話しかける

文字起こしのサーバーを指定すると、入力欄にマイクのボタンが出ます。押して話し、0.7 秒黙ると文字が入力欄に入るので、確かめて送ります。もう一度押すと、黙るのを待たずに区切れます。1 回は 15 秒までです。

`llama-server` で [Qwen3-ASR](https://huggingface.co/Qwen/Qwen3-ASR-0.6B) の GGUF を、会話用とは別のポートで動かします。日本語の指定が効くのは、2026 年 12 月 21 日以降の llama.cpp です。

```bash
llama-server -m <Qwen3-ASR の .gguf> --mmproj <mmproj の .gguf> --port 8081 --ctx-size 2048 --parallel 1 --cache-ram 0
```

```bash
python3 server.py --port 8765 --llm-endpoint … --tts-endpoint … --stt-endpoint http://127.0.0.1:8081/v1/audio/transcriptions
```

`--ctx-size` は省かないでください。省くと長い文脈の分まで確保し、0.6B でも 7GB 以上のメモリを使います。15 秒の録音には 2048 で足ります。[Q8 版](https://huggingface.co/ggml-org/Qwen3-ASR-0.6B-GGUF)は Mac mini（M6、24GB）で 1 文が平均 0.14 秒、約 1.4GB でした。疑問文の「？」はよく落ちます。

録音は指定した接続先にだけ送り、保存しません。ブラウザがマイクを許すのは、同じ PC の `localhost` か HTTPS だけです。スマホから使うときは、HTTPS で開ける仕組み（VPN の機能など）を用意し、その名前を `--allow-host` で許可します。

## Muse のスペースで話す

返事を Muse のエージェントに任せて、Muse のスペースの中でキャラと話せます。手元の LLM やサーバーは要りません。絵を渡して Muse にすべて任せる方法は [Muse で話す](docs/MUSE_SPACE.md) にあります。

PC で作ったモデルを持ち込むこともできます。`lines/<モデルID>/口調とペルソナ.md` があるモデルで、次を実行します。

```bash
.venv/bin/python scripts/make_space.py <モデルID>
```

`work/space/<モデルID>.zip` ができます。Muse のチャットに添付して、次のように頼みます。

```text
添付のzipを /home/hatch/live2d-space/ に展開して、中の SKILL.md に従って、このキャラと話せるスペースを作って。
```

- zip にはキャラの絵、口調、セリフが入り、Muse に送られます。原画と声は入りません。声は Muse の中で用意します
- 会話と「覚えていること」は Muse のスペースに保存され、ホーム画面の記録とはつながりません
- 元にする muse-talk の版は `scripts/make_space.py` に固定しています。Muse の SDK は公開されていないため、`tests/space.py` は代わりの SDK で組み立てて確かめます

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

### 背景ありの絵を動かす（シーンモード）

縦長（`2:3` / `9:16`）でも横長（`3:2` / `16:9`）でも、背景ありの 1 枚絵を 2 層（透過キャラ `original.png` ＋ キャラ裏を補完した同寸背景 `bg.png`）にして組み込めます。

1. 元絵を `work/models/<絵の名前>/scene_raw.png` に置き、背景除去した透過キャラを `original.png` に保存します
2. 画像編集ツール等で人物を消した背景を用意し、キャラ輪郭の内側だけに合成して `bg.png` を作ります（静止時の元絵背景を無傷のまま残せます）:
   ```bash
   .venv/bin/python scripts/composite_scene_bg.py work/models/<絵の名前> <背景編集画像> --preview
   ```
3. `models/<id>.json` に `scene`（`background`、`parallax`、`focus`、任意の `particles`）を足して `build_avatar.py` でビルドします。詳しい手順と設計例は [skills/avatar-builder/SKILL.md](skills/avatar-builder/SKILL.md) にあります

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
.venv/bin/python -m unittest discover -s tests -p 'test_*.py'
```

```bash
for t in fluid reactions cheek mouth ears imozuru_motion; do node tests/$t.mjs; done
```

サーバーを起動した状態で、Google Chrome を使う画面のテストもあります。

```bash
uv run --no-project --with playwright python tests/editor.py
```

```bash
uv run --no-project --with playwright python tests/home.py
```

Muse のスペースのテストは [bun](https://bun.sh/) を使います。サーバーは要りません。

```bash
uv run --no-project --with playwright --with pillow python tests/space.py
```

## ライセンス

作者: [Luna-a11y603](https://github.com/Luna-a11y603)（X: [@Luna_AIart_](https://x.com/Luna_AIart_)）

**商用利用はできません。** プログラムは [PolyForm Noncommercial 1.0.0](LICENSE.md) で、非営利なら使用・改変・再配布ができます。ソースは公開していますが、いわゆるオープンソースライセンスではありません。

再配布や改変版の公開では、`LICENSE.md` と `NOTICE.md`（作者表記の `Required Notice` の行を含む）を必ず付けてください。**作者表記を消して、自作として配ることはできません。** 改変した場合は、このリポジトリを元にしたことと、変えた点を書いてもらえると助かります。

見本キャラの絵は別の条件で、このツールの見本としてのみ使えます。詳しくは [NOTICE.md](NOTICE.md) を見てください。
