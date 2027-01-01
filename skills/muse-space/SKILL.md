---
name: muse-space
description: Muse のスペースに、動くキャラ（Luna Avatar Studio のモデル）と話せる画面を作る、更新する、直すときに使う。「Museのスペースでこのキャラと話したい」「スペース版を作って」「触ったときの声を作り直して」など。スタジオやローカルLLMのホーム画面には使わない。
---

# 動くキャラと話せる Muse のスペース

返事は Muse のエージェントが考え、声は同じ VM の irodori-cpu が作る。画面のキャラは絵 1 枚から動き、触ると決まったセリフを話す。会話のしくみは [muse-talk](https://github.com/nyosegawa/muse-talk) のものを使う（非公式。Meta の製品ではない）。

この手順書は、次のフォルダ（以下 `P`）と一緒に使う。

| 場所 | 中身 |
|---|---|
| `P/template/` | スペースに重ねるファイル一式。muse-talk の `template/` にキャラを組み込んだもの |
| `P/tools/speak-lines.py`、`lines.json` | 触ったときのセリフを録音する道具と、セリフ（ないキャラもある） |

フォルダがなく、[Luna Avatar Studio](https://github.com/Luna-a11y603/Luna_avatar_studio) のリポジトリがあるときは、`python3 scripts/make_space.py <モデルID>` で `work/space/<モデルID>/` に作る（git と Pillow が必要）。モデルやセリフがまだなければ、先にリポジトリの `docs/MUSE_SPACE.md` の順に作る。zip を受け取ったときは `/home/hatch/live2d-space/` に展開する。消えない場所は `/home/hatch` の下だけ。

あなた自身の名前、性格、声、記憶（SOUL.md、IDENTITY.md、MEMORY.md）は変えない。キャラの口調やセリフを取り入れない。

## 作る

### 1. muse-talk を用意し、始める前に一度だけ伝える

```sh
if [ -d /home/hatch/muse-talk/.git ]; then git -C /home/hatch/muse-talk pull -q --ff-only
else git clone -q --depth 1 https://github.com/nyosegawa/muse-talk /home/hatch/muse-talk; fi
```

`/home/hatch/muse-talk/skills/muse-talk/SKILL.md` と `references/space.md`、`references/voice.md` を読む。そのうえで、入れるもの（irodori-cpu とモデル、約 1.7 GB。入っていれば不要）、作るもの（声、スペース、触ったときの声）を利用者に数行で伝え、一度だけ了承をもらう。

muse-talk の手順との違いは次の 4 つ。ほかは muse-talk の手順に従う。

- **顔アイコンは作らない。** `P/template/` に入っている
- **`template/` は muse-talk のものではなく、`P/template/` を使う。** 混ぜない
- **`character.json` は書き直さない。** できているものの `voice.irodori.voiceFile` と `install` だけを合わせる
- **ガワは `client/src/skin/` と `client/src/avatar/` の両方。** `references/skin.md` の顔アイコンの話は当てはまらない

### 2. 声

1. `/home/hatch/irodori/voices/` に、このキャラの声がすでにないか見る。前に作った声（`<モデルID>.voice.gguf` など）があれば、使ってよいか利用者に確かめ、作り直さない
2. なければ `references/voice.md` のとおりに用意する。利用者が声のファイルを添付したら、それを使う。言葉から作るときは候補を聞かせて選んでもらう。実在の人の声に、本人の了承なく似せない
3. 選ばれた声の場所を `character.json` の `voice.irodori.voiceFile` に書く

### 3. スペース

`references/space.md` のとおり、スペースを作り、`P/template/` を重ね、依存と型宣言を足し、`fetch-chibi.py` を実行し、ビルドする。日本語だけなので `onnxruntime-web` は足さない。`install.spaceDir` は、できたスペースのフォルダと完全に同じにする。スペースはキャラの名前で新しく作り、ほかのスペースは変えない。公開範囲は利用者だけにする。

`client/src/avatar/*.js` は素の JavaScript で、型の検査には入れない。`model.json` に絵が文字列で入っているので、JS のバンドルは 1.3 MB ほどになる。ビルドがこの大きさや形で止まったら、動きを変えずに直し、何を変えたかを利用者に伝える。

### 4. 声を起動し、1 回話してみる

```sh
python3 /home/hatch/muse-talk/scripts/speak-reply.py --config <space>/server/src/character.json --setup
```

`talk` アクションを `{ "text": "ただいま" }` で呼び、1 分以内に `getTurn` の `segments` と `<space>/shared/voice/turn-<id>-1.wav` ができることを確かめる。

### 5. 触ったときの声（`P/tools/lines.json` があるとき）

```sh
python3 P/tools/speak-lines.py --config <space>/server/src/character.json --lines P/tools/lines.json --only head_01,cheek_01,greet_08
```

まず数本を利用者に聞かせ、よければ `--only` を外して全部作る。1 本ずつ保存するので、途中で止まっても同じコマンドで続きから作れる。`--list` で残りがわかる。声がないセリフは、字幕と口の動きだけになるので、作っている間もスペースは使える。

### 6. 渡す

確かめたことと、確かめられなかったことを分けて短く伝える。利用者には次を試してもらう。

- キャラを触る。最初に触ったとき、画面に出ているあいさつを声で言う
- 文字で話しかける
- iPhone か Android のアプリで、入力欄の電話のボタンから通話する。話し終えて 0.7 秒ほど黙ると送られ、返事のあとまた聞く。話している途中で画面を触ると、止めて聞く。初回は聞き取りのモデル（18 MB）を取りに行く。PC のスペースではマイクを使えない
- 予定や好みを話すと、ハートのボタンの「覚えていること」に入る

## 変える

| 頼まれたこと | すること |
|---|---|
| 口調、性格、呼び名 | `server/src/character.json` の `speakingStyle`、`persona`、`userName`。読みが違う呼び名は `userNameReading` も足す。ビルドし直し、呼び名を変えたら `speak-lines.py` も実行する（名前の入った行だけ作り直す） |
| セリフを 1 本だけ作り直す | `P/tools/lines.json` のその行の `seed` か `speech` を変えて、`speak-lines.py --only <id>` |
| セリフの字幕を変える | `client/src/avatar/model.json` の `lines` の `text`。ビルドし直す |
| 大きさ、位置 | `client/src/avatar/model.json` の `frame`（どれも %）。ビルドし直す |
| 背景（通常モデル） | `client/src/skin/assets/` の `day.webp`、`evening.webp`、`night.webp`（縦長、200 KB 前後） |
| 背景（シーンモデル） | `rig.json` に `scene` があるモデルは `make_space.py` が専用の `bg.webp` と `scene.js` を自動同梱し、時間帯背景の代わりに視差・パーティクル付きで描画する。縦長シーン（`2:3` / `9:16`）はスマホ縦画面のスペースにそのまま収まり、横長シーンは `scene.focus` 中心に左右がトリミングされる |
| 時刻のずれ | `character.json` の `timeZone` |
| 新しい版にする | 新しい `P/template/` を重ねる。`server/src/character.json` は上書きせず、`skin/` を変えていたら変更を移す |

## うまくいかないとき

| 見えること | 見る所 |
|---|---|
| 丸い顔の絵だけが出る | WebGL2 が使えない画面。会話はできる |
| 触っても声が出ない | `speak-lines.py --list`。作った直後なら 1 分待って触る |
| 通話が「聞いています」にならない | マイクの許可。アプリで開いているか。`client/dist/assets/ears.worker.data` があるか |
| 声が別人になる、返事が来ない | muse-talk の SKILL.md の「When something goes wrong」 |
