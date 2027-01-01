# エージェント向けの手引き

1 枚の透過イラストから、まばたき・視線・口パク・髪揺れで動くアバターを作るリポジトリ。画像を作る道具は問わない。使い方は [README.md](README.md)、座標の決め方は [skills/avatar-builder/SKILL.md](skills/avatar-builder/SKILL.md)、画面の操作は [skills/avatar-studio/SKILL.md](skills/avatar-studio/SKILL.md)、触ったときのセリフは [skills/character-tap-lines/SKILL.md](skills/character-tap-lines/SKILL.md)、Muse のスペースは [docs/MUSE_SPACE.md](docs/MUSE_SPACE.md) と [skills/muse-space/SKILL.md](skills/muse-space/SKILL.md)。Muse の VM で「この絵のキャラと話せるスペースを作って」と頼まれたら、docs/MUSE_SPACE.md の「Muse での手順」に従う。

## 新しいキャラを追加する

1. **準備**: `uv venv --python 3.12 && uv pip install -r requirements.txt`
2. **原画**: `work/models/<原画名>/original.png` に置く。背景が本当に透明な PNG で、両目と口が見える 1 人の絵
3. **設計**: 目と口の座標を `models/<id>.json` に書く。人が操作できるなら `/landmarks.html` の 6 点指定が早い
4. **表情素材**: 下の手順
5. **ビルド**: `.venv/bin/python scripts/build_avatar.py models/<id>.json`（作り直すときは `--replace`）
6. **確認**: `python3 server.py --port <空きポート>` を起動し、`/check-hair.html?model=<id>` の画像を目で見る。`PASS` は描画エラーがないという意味だけで、見た目は判定しない。閉じ目の黒ずみ、二重の線、口の位置を見る

## 表情素材

1. `.venv/bin/python scripts/make_kit.py models/<id>.json` を実行する
2. `work/models/<原画名>/kit/PROMPTS.md` の指示文ごとに、`kit/face.png` を参照画像にして**編集**で 1 枚ずつ作る。文章だけから新しく描かせない
3. `materials/face/<名前>.png` に保存する。名前は `eyes_half`、`eyes_closed`、`eyes_happy`、`mouth_a`、`mouth_o`、`mouth_smile`。`eyes_half` を置くなら `eyes_closed` も必要
4. 口の大きさは通常の口の幅が基準。笑顔は 1.2〜1.5 倍、「あ」は同じくらい、「お」は 0.4〜0.8 倍が目安。ビルドが倍率を表示する。合わない表情は `web/profiles/<id>.json` の `off` に入れると通常の顔で代用される。唇が厚いときは設計の `mouth.lips`（0〜1、既定 0.5）を下げてビルドし直す
5. ビルドが「元の顔と重なりません」で止まったら、構図か顔が変わっている。作り直す。検査をゆるめて通さない

前髪が目に重なる絵では、目の 3 枚を前髪ごと編集する。笑顔の目は、開き目ではなく閉じ目の絵から編集すると瞳が残りにくい。

自分に画像生成の機能がなければ、`face.png` と `PROMPTS.md` の場所を利用者に伝え、画像を置いてもらう。素材がない表情は簡易の線画になるので、その旨を伝える。

## ホーム画面

`/home.html?model=<id>` は `lines/<id>/lines.json` を読み、触った場所ごとに話す。セリフは `skills/character-tap-lines` で作り、`lines.json` をこの場所に置く。声は `lines/<id>/voice/` に置く（Git には入れない）。触れる場所は `/zones.html?model=<id>` で絵に合わせる（楕円配置に加え、拡大＋ブラシ塗り・消しゴム編集に対応）。反応の決まりは `web/reactions.js` だけに書き、画面側に重ねて書かない。背景ありシーンモデル（`scene` 指定）は縦長・横長の両方に対応しており、横長のみ縦持ちスマホで 90° 横画面へ自動切替され、縦長は縦画面のまま視差・パーティクル付きで動く（手順は [skills/avatar-builder/SKILL.md](skills/avatar-builder/SKILL.md)）。

会話は `chat.py`（サーバー側）と `web/chat.js`、マイクは `web/ears.js` にある。会話には `lines/<id>/口調とペルソナ.md` が要る。LLM、声、文字起こしの接続先は利用者に確認し、外部のサービスを勝手に指定しない。`work/chat/` は利用者の会話なので、中身を読んだり消したりするのは頼まれたときだけにする。

頭・手・肩・持ち物など絵にある場所を登録する。未成年、または未成年に見えるキャラには `chest` を入れない。揺れの範囲は `/shake.html?model=<id>` で拡大しながら塗り、共有するなら `web/shake/<id>.json` に置く。ファイルがなければ、触れる場所の `chest` の上に左右の楕円を置いて揺らす（`chestShake`）。鎖骨、肩、髪は塗らない。

## Muse のスペース

`scripts/make_space.py <id>` が、muse-talk の決まった版に `space/` と `web/` の描画、キャラの絵とセリフを組み込み、Muse に渡す材料（`work/space/<id>/` と zip）を作る。`lines/<id>/口調とペルソナ.md` が要る。Muse 側の手順は [skills/muse-space/SKILL.md](skills/muse-space/SKILL.md)。`web/` の `mesh_renderer.js`、`motion.js`、`reactions.js`、`shake.js` などはスペースでもそのまま動くので、サーバーへの接続や画面の要素を持ち込まない。できた zip は絵を含むので Git に入れない。

## 決まり

- 絵を外部の生成サービスに送るのは、利用者がその道具を使うと決めたときだけ。送るのは `kit/face.png`。`original.png` には生成情報が残っていることがあるので送らない
- 原画と素材を Git に入れない（`work/` は除外済み）。ビルド結果の `assets/models/<id>/` には絵が含まれるので、公開してよいか利用者に確かめてからコミットする
- 見本の Luna（`pink-hoodie` と `lines/pink-hoodie/`）は、頼まれていなければ変えない
- 商用利用はできない。条件は [NOTICE.md](NOTICE.md)。`LICENSE.md`、`NOTICE.md`、ソース先頭と画面の作者表記は消さない

## テスト

```sh
.venv/bin/python -m unittest discover -s tests -p 'test_*.py'
for t in fluid reactions cheek mouth ears imozuru_motion; do node tests/$t.mjs; done   # または deno run --allow-read
uv run --no-project --with playwright python tests/editor.py   # 起動中のサーバー（STUDIO_URL で変更可）と Chrome を使う
uv run --no-project --with playwright python tests/home.py     # 同上
uv run --no-project --with playwright --with pillow python tests/space.py   # Muse のスペース。bun を使う。サーバーは不要
```
