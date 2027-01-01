---
name: avatar-builder
description: 透過イラストや背景ありイラスト（縦長・横長シーン両対応）から Luna Avatar Studio のモデルを追加・再生成するとき、目や口の切り出し、表情素材、閉じ目高さ、瞳や髪の境界を直すときに使う。既存モデルのスライダー調整や起動は avatar-studio を使う。
---

# アバターを作る

リポジトリのルートで作業する。全体の流れと素材の作り方は `AGENTS.md`、設計の見本は `models/pink-hoodie.json`。見た目の強さや位置だけなら、作り直す前に `/edit.html?model=<id>` で直るか確かめる。

## 設計 JSON

左右はすべて画面基準。前のモデルの座標を使い回さず、目元を拡大して読む。

- `source` は原画のフォルダ名、`size` は原寸、`origin` は顔の左上。`head`・`eyes`・`mouth` は `origin` からの相対座標、`motion` は原画全体の座標
- `eyes` は左右それぞれ、中心 `center`、傾き `slope`（dy/dx）、閉じ目の幅 `span`、まつ毛まで囲む `cut`、動く部分の `lid`、白目の内側 `aperture`、瞳の楕円 `iris` [中心x, 中心y, 半径x, 半径y, 角度]、髪や影を避けた肌の点 `skin`
- `iris` は隠れた部分も含む楕円にする。横目の絵では瞳の実際の位置に合わせる
- `scripts/iris.py` が描かれた瞳の輪郭で切り抜き、まぶたに隠れた瞳と、瞳の裏の白目を補う。白目の色と影はその絵の白目から取るので、`aperture` には瞳の左右の白目を含め、肌やまつ毛を入れない。ビルドが「瞳の楕円の〇%が白目」と出したら `iris` を絵に合わせて直す。「白目の色を読み取れず」と出た目（前髪に覆われた目など）は共通の色になる。視線を上下左右に動かし、白目の色の段差、まつ毛の混入、色の筋を見る
- `lid` に髪や二重の線を入れない
- 目尻の髪の境界は `edge`、髪が途切れる場合は `bridge`（上下の無傷の断面を各 [左x, 左y, 右x, 右y]）で補える
- `mouth` は中心、幅、角度、唇を囲む `cut`、`skin`。`lips` で開いた口の唇の濃さを変える。原画の口が笑顔で開いているときは `originalPose` を `mouth_smile` にし、`mouth_closed` の素材を用意する
- `motion.headZone` と `chest` は [中心x, 中心y, 半径x, 半径y]。顔全体を `headZone` に収める。`locks` は同じ 4 値にばね名と振幅を足す。ばね名は `frontHairX`・`sideHairL`・`sideHairR`・`backHairL`・`backHairR`。顔や手を巻き込まない
- 体から離れた飾りがあれば `accent` に [左, 上, 右, 下]。切れ目は透明な部分に置く

## 素材を選ぶ

- 顎や横髪の輪郭が途切れたもの、閉じ目に瞳の色が残ったもの、毛先の形が大きく違うものは使わない
- 閉じ目の高さ: 通常閉眼（`eyes_closed`）は開いた目の上から **67〜85%** 付近まで降りているのが自然。ビルド出力に `左 XX% / 右 XX%` が出るので、高すぎる場合は作り直すか、設計に `"blinkDrop": 0.82`・`"happyDrop": 0.45` を指定してまつ毛ストロークを剛体移動させる
- まつ毛の色と太さが、開き目・半目・閉じ目・笑顔でそろっているか並べて見る。違えば指示文に色を書いて作り直す
- 口の倍率は目安。必ず絵も見る

## 背景ありイラスト（シーンモード：縦長・横長両対応）

背景とキャラを分けた 2 層構成（`original.png` + `bg.png` または `bg.webp`）にすると、視差・パーティクル付きで動くシーンモデルになる。縦長（`2:3` / `9:16`）も横長（`3:2` / `16:9`）もそのまま対応する。

1. **原画とキャラ分離**: 元の背景あり画像を `work/models/<原画名>/scene_raw.png` に保存し、背景除去ツール等でキャラだけを透過分離して `work/models/<原画名>/original.png` に置く。白い服やファーに接する太陽・照明・欄干など背景側の明るい物がキャラ側に残っていないか目視確認する（残ると視差で二重に動くため、輪郭線の外側だけを消す）。
2. **背景の人物除去**: 画像編集モデル（Qwen Image Edit、GPT Image、Nano Banana、Photoshop 等。外部送信は利用者が選んだ道具のみ）に `scene_raw.png` を渡し、**構図・カメラ角度・画風・光を保ったまま人物だけを取り除く**。指示文の例:
   ```text
   Remove the character completely (including hair, accessories, clothes, hands, and legs).
   Keep the exact same camera angle, framing, lighting, anime illustration style, and every
   background element untouched: seamlessly continue the room, furniture, windows, and scenery
   behind where the character was. Empty scenery, no humans, nobody.
   ```
   （日本語で指示する道具なら「人物（髪・飾り・服・手足を含む）だけを完全に取り除き、カメラ角度・構図・光・画風を変えずに背後の部屋や風景を自然に続けてください。人物なし。」）
   ※ 編集後の画像解像度が元絵より低い場合は、アニメ向け超解像（RealESRGAN 等）で元寸に近づけておくと継ぎ目が目立ちにくい。
3. **内側限定合成と視差プレビュー**: 同梱の補助スクリプトで自動位置合わせ＋**キャラ輪郭の内側限定合成（2〜3px 膨張＋1.5px ぼかし）** を行い、`bg.png` と左右 ±25px 視差プレビューを作る。静止時に見える元絵の背景を壊さず、視差移動でも継ぎ目が出ない。
   ```bash
   .venv/bin/python scripts/composite_scene_bg.py work/models/<原画名> <背景編集画像> --preview
   ```
   できた `bg_parallax_preview.png` を目視し、頭・髪・肩・膝の裏に線の途切れや色段差がないことを確認する。
4. **設計 JSON の `scene` 指定**: パーツ名と重複しない単一ファイル名で `background` を指定する。
   - **縦長シーン（例: `1536×2304`、`2:3`）** — スマホ縦画面ではそのまま縦表示、PC 横画面でも目元が切れないよう `focus[1]` を顔〜胸上（`0.25〜0.28`）に置く:
     ```json
     "scene": {
       "background": "bg.webp",
       "parallax": {"background": 1.0, "character": 0.32, "maxShift": 30},
       "focus": [0.50, 0.26],
       "particles": {"preset": "sunmotes", "count": 36, "color": [255, 240, 200]}
     }
     ```
   - **横長シーン（例: `3456×2304`、`3:2`）** — 縦持ちスマホでは自動で 90° 横画面へ切替。超横長画面で頭頂が切れないよう `focus[1]` を `0.34` 付近に置く:
     ```json
     "scene": {
       "background": "bg.webp",
       "parallax": {"background": 1.0, "character": 0.32, "maxShift": 36},
       "focus": [0.60, 0.34],
       "particles": {"preset": "sunmotes", "count": 34, "color": [255, 228, 158]}
     }
     ```
5. `build_avatar.py` が寸法とパス安全性を検証して `parts/bg.webp` を生成する。`scripts/make_space.py` も背景と `scene.js` を自動で同梱する。

## 確認

開眼・半目・閉眼（閉じ目の高さと笑顔目との差）・ウィンク・笑顔・照れ・左右の視線・「あ」・「お」・無音の口パクに加え、2.5D 頭回転時の首元ズレや顔巻き込みがないか、2 段髪揺れの毛先追従が自然かを目で見る。元の線や目尻の欠け、二重の線、髪の白い縁を直す。シーンモデルは PC 横画面（1280×720）とスマホ縦画面（390×844）の両方で顔切れ・視差境界・背景の二重描画がないか確認する。以前使った素材が見つからないとビルドは止まる。素材を戻すか、意図した変更のときだけ `--simple` を付ける。自分で起動したサーバーは終了する。
