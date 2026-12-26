// mahjong-helper 的 mjai 轉接（MIT）。setup 腳本把這個檔案放進它的原始碼資料夾，和它的 main 套件一起編譯，
// 所以場面追蹤（roundData）、危險度（analysisTilesRisk）、推薦（simpleBestDiscardTile、getBestDefenceTile、CalculateMeld）都是它原本的函式。
//
//	mahjong-helper-mjai            讀標準輸入的 mjai，回答 request_action
//	mahjong-helper-mjai --cli ...  原本的命令列
//
// 它只列出推薦、沒有替玩家決定的事（有人可能聽牌時要攻要守、要不要立直、要不要吃碰、槓、九種九牌），
// 用固定規則補，回答帶 fill。規則寫在 scripts/riichi-lab/bench/notes/mahjong-helper.md。
package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io/ioutil"
	"os"
	"sort"
	"strings"

	"github.com/EndlessCheng/mahjong-helper/util"
	"github.com/EndlessCheng/mahjong-helper/util/model"
	"github.com/fatih/color"
)

// 它在畫面上顯示安牌的門檻：某家聽牌率超過 50%（cli.go 的 minShownTenpaiRate4，是函式內的常數，拿不到所以重寫一次）
const benchDangerRate = 50.0

type benchAction struct {
	Type       string        `json:"type"`
	Actor      int           `json:"actor"`
	Target     *int          `json:"target,omitempty"`
	Pai        string        `json:"pai,omitempty"`
	Consumed   []string      `json:"consumed,omitempty"`
	Tsumogiri  *bool         `json:"tsumogiri,omitempty"`
	Candidates []benchAction `json:"candidates,omitempty"`
}

type benchEvent struct {
	benchAction
	Seq        int           `json:"seq"`
	Possible   []benchAction `json:"possible_actions"`
	ID         int           `json:"id"`
	Bakaze     string        `json:"bakaze"`
	Kyoku      int           `json:"kyoku"`
	Honba      int           `json:"honba"`
	Oya        int           `json:"oya"`
	DoraMarker string        `json:"dora_marker"`
	Tehais     [][]string    `json:"tehais"`
}

type benchReply struct {
	Type      string     `json:"type"`
	Seq       int        `json:"seq"`
	Actor     *int       `json:"actor,omitempty"`
	Target    *int       `json:"target,omitempty"`
	Pai       string     `json:"pai,omitempty"`
	Consumed  []string   `json:"consumed,omitempty"`
	Tsumogiri *bool      `json:"tsumogiri,omitempty"`
	Fill      string     `json:"fill,omitempty"`
	Message   string     `json:"message,omitempty"`
	Info      *benchInfo `json:"info,omitempty"` // 對照用：原版的推薦
}

type benchInfo struct {
	Attack  string  `json:"attack,omitempty"`  // 進攻推薦
	Defence string  `json:"defence,omitempty"` // 防守推薦
	Danger  bool    `json:"danger"`            // 原版會顯示安牌
	Call    string  `json:"call,omitempty"`    // 鳴牌分析的第一列：用哪兩張、切哪張
	Shanten int     `json:"shanten"`
	Point   float64 `json:"point"` // 第一列的局收支
}

// 它的字牌順序：東南西北白發中，和 mjai 的 E S W N P F C 一樣
var benchHonors = "ESWNPFC"

func benchTile(pai string) (tile int, red bool) {
	if len(pai) == 1 {
		if i := strings.Index(benchHonors, pai); i >= 0 {
			return 27 + i, false
		}
	} else if s := strings.IndexByte("mps", pai[1]); s >= 0 && pai[0] >= '1' && pai[0] <= '9' {
		if len(pai) == 2 {
			return s*9 + int(pai[0]-'1'), false
		}
		if pai[0] == '5' && pai[2:] == "r" {
			return s*9 + 4, true
		}
	}
	panic("不認得的牌：" + pai)
}

func benchName(tile int) string {
	if tile < 0 {
		return ""
	}
	if tile >= 27 {
		return benchHonors[tile-27 : tile-26]
	}
	return fmt.Sprintf("%d%c", tile%9+1, "mps"[tile/9])
}

// benchTable 是 DataParser：把 mjai 事件交給原版的 roundData.analysis。
// 走天鳳那條路（事件分法和 mjai 一樣：立直宣告、打牌、新寶牌都是分開的訊息）。
type benchTable struct {
	*roundData
	e    benchEvent
	seat int

	plan      int   // 吃碰、立直時一併決定要切的牌；沒有就是 -1
	planWaits []int // 立直後的待牌
	broken    error // 這一局的場面已經壞了
}

func newBenchTable() *benchTable {
	t := &benchTable{plan: -1}
	t.roundData = newGame(t)
	t.roundData.skipOutput = true
	t.roundData.playerNumber = 4
	t.roundData.gameMode = gameModeMatch
	return t
}

func (t *benchTable) who(seat int) int { return (seat - t.seat + 4) % 4 }

func (t *benchTable) GetDataSourceType() int { return dataSourceTypeTenhou }
func (t *benchTable) GetSelfSeat() int       { return -1 }
func (t *benchTable) GetMessage() string     { return "" }
func (t *benchTable) SkipMessage() bool      { return false }
func (t *benchTable) IsLogin() bool          { return false }
func (t *benchTable) HandleLogin()           {}
func (t *benchTable) IsInit() bool           { return t.e.Type == "start_kyoku" }
func (t *benchTable) ParseInit() (roundNumber int, benNumber int, dealer int, doraIndicators []int, handTiles []int, numRedFives []int) {
	wind, _ := benchTile(t.e.Bakaze)
	marker, _ := benchTile(t.e.DoraMarker)
	numRedFives = make([]int, 3)
	for _, pai := range t.e.Tehais[t.seat] {
		tile, red := benchTile(pai)
		handTiles = append(handTiles, tile)
		if red {
			numRedFives[tile/9]++
		}
	}
	return 4*(wind-27) + t.e.Kyoku - 1, t.e.Honba, t.who(t.e.Oya), []int{marker}, handTiles, numRedFives
}
func (t *benchTable) IsSelfDraw() bool { return t.e.Type == "tsumo" && t.e.Actor == t.seat }
func (t *benchTable) ParseSelfDraw() (int, bool, int) {
	tile, red := benchTile(t.e.Pai)
	return tile, red, -1
}
func (t *benchTable) IsDiscard() bool { return t.e.Type == "dahai" }
func (t *benchTable) ParseDiscard() (who int, discardTile int, isRedFive bool, isTsumogiri bool, isReach bool, canBeMeld bool, kanDoraIndicator int) {
	discardTile, isRedFive = benchTile(t.e.Pai)
	return t.who(t.e.Actor), discardTile, isRedFive, *t.e.Tsumogiri, false, false, -1
}
func (t *benchTable) IsOpen() bool {
	_, ok := benchMelds[t.e.Type]
	return ok
}

var benchMelds = map[string]int{"chi": meldTypeChi, "pon": meldTypePon, "daiminkan": meldTypeMinkan, "ankan": meldTypeAnkan, "kakan": meldTypeKakan}

func (t *benchTable) ParseOpen() (int, *model.Meld, int) {
	m := &model.Meld{MeldType: benchMelds[t.e.Type]}
	for _, pai := range t.e.Consumed {
		tile, red := benchTile(pai)
		m.Tiles = append(m.Tiles, tile)
		m.ContainRedFive = m.ContainRedFive || red
	}
	if t.e.Pai == "" { // 暗槓
		m.CalledTile = m.Tiles[0]
	} else {
		tile, red := benchTile(t.e.Pai)
		m.CalledTile = tile
		m.Tiles = append(m.Tiles, tile)
		m.ContainRedFive = m.ContainRedFive || red
		m.RedFiveFromOthers = red && m.MeldType != meldTypeKakan
	}
	sort.Ints(m.Tiles)
	return t.who(t.e.Actor), m, -1
}
func (t *benchTable) IsReach() bool                       { return t.e.Type == "reach" }
func (t *benchTable) ParseReach() int                     { return t.who(t.e.Actor) }
func (t *benchTable) IsFuriten() bool                     { return false }
func (t *benchTable) IsRoundWin() bool                    { return false } // 和牌、流局不影響打法，不交給它（原版只會印字）
func (t *benchTable) ParseRoundWin() ([]int, []int)       { return nil, nil }
func (t *benchTable) IsRyuukyoku() bool                   { return false }
func (t *benchTable) ParseRyuukyoku() (int, []int, []int) { return 0, nil, nil }
func (t *benchTable) IsNukiDora() bool                    { return false }
func (t *benchTable) ParseNukiDora() (int, bool)          { return 0, false }
func (t *benchTable) IsNewDora() bool                     { return t.e.Type == "dora" }
func (t *benchTable) ParseNewDora() (kanDoraIndicator int) {
	kanDoraIndicator, _ = benchTile(t.e.DoraMarker)
	return
}

func (t *benchTable) on(e benchEvent) (err error) {
	defer func() {
		if x := recover(); x != nil {
			err = fmt.Errorf("%s: %v", e.Type, x)
		}
	}()
	t.e = e
	switch e.Type {
	case "start_game":
		*t = *newBenchTable()
		t.roundData.parser = t
		t.seat = e.ID
		return nil
	case "start_kyoku":
		t.plan, t.planWaits = -1, nil
	case "dahai":
		if e.Actor == t.seat {
			t.plan = -1
			if t.players[0].isReached && t.planWaits == nil {
				// 立直宣言牌：原版從這裡開始不再更新自己的手牌，所以現在就記下待牌（程序重開、重放紀錄時也算得出來）
				hand := append([]int{}, t.counts...)
				tile, _ := benchTile(e.Pai)
				hand[tile]--
				_, waits := util.CalculateShantenAndWaits13(hand, t.leftCounts)
				t.planWaits = waits.AvailableTiles()
				if t.planWaits == nil {
					t.planWaits = []int{}
				}
			}
		}
	}
	return t.analysis()
}

// 有沒有人的聽牌率高到原版會顯示安牌
func benchDanger(l riskInfoList) bool {
	for _, ri := range l[1:] {
		if ri.tenpaiRate > benchDangerRate {
			return true
		}
	}
	return false
}

func benchFind(list []benchAction, kind string) *benchAction {
	for i := range list {
		if list[i].Type == kind {
			return &list[i]
		}
	}
	return nil
}

func (t *benchTable) answer(a *benchAction, fill []string, info *benchInfo) *benchReply {
	r := &benchReply{Type: a.Type, Pai: a.Pai, Consumed: a.Consumed, Tsumogiri: a.Tsumogiri, Target: a.Target, Fill: strings.Join(fill, "＋"), Info: info}
	if a.Type != "none" {
		r.Actor = &t.seat
	}
	return r
}

// 切這種牌的哪一張：不是赤的優先（原版只剩赤五才算切赤五），同樣的牌剛摸的優先
func benchCut(list []benchAction, tile int) *benchAction {
	var best *benchAction
	score := -1
	for i := range list {
		a := &list[i]
		if a.Type != "dahai" {
			continue
		}
		k, red := benchTile(a.Pai)
		if k != tile {
			continue
		}
		s := 0
		if !red {
			s += 2
		}
		if *a.Tsumogiri {
			s++
		}
		if s > score {
			best, score = a, s
		}
	}
	return best
}

func (t *benchTable) decide(can []benchAction) (r *benchReply, err error) {
	defer func() {
		if x := recover(); x != nil {
			r, err = nil, fmt.Errorf("request_action: %v", x)
		}
	}()
	// 只有一種做法（立直後摸切等），不用問
	if len(can) == 1 {
		return t.answer(&can[0], nil, nil), nil
	}
	if t.players[0].isReached && t.plan < 0 { // 立直後：原版進入看戲模式，不再分析
		if win := benchFind(can, "hora"); win != nil {
			tile, _ := benchTile(win.Pai)
			if util.InInts(tile, t.planWaits) {
				return t.answer(win, nil, nil), nil
			}
			return t.answer(win, []string{"和牌：不在它列出的進張"}, nil), nil
		}
		if cut := benchFind(can, "dahai"); cut != nil {
			return t.answer(cut, []string{"不槓"}, nil), nil
		}
	}
	if t.plan >= 0 {
		// 吃碰之後、立直宣言：要切的牌在上一步已經一起決定
		cut := benchCut(can, t.plan)
		if cut == nil {
			return nil, fmt.Errorf("預定要切的 %s 不能切", benchName(t.plan))
		}
		return t.answer(cut, nil, nil), nil
	}
	if benchFind(can, "none") != nil {
		return t.claim(can)
	}
	return t.turn(can)
}

// 摸牌後
func (t *benchTable) turn(can []benchAction) (*benchReply, error) {
	pi := t.newModelPlayerInfo()
	shanten := util.CalculateShanten(pi.HandTiles34)
	if win := benchFind(can, "hora"); win != nil {
		if shanten == -1 { // 【已和牌】
			return t.answer(win, nil, nil), nil
		}
		return t.answer(win, []string{"和牌：它不認得國士"}, nil), nil
	}
	if a := benchFind(can, "ryukyoku"); a != nil {
		return t.answer(a, []string{"九種九牌：流局"}, nil), nil
	}
	fill := []string{}
	if benchFind(can, "ankan") != nil || benchFind(can, "kakan") != nil {
		fill = append(fill, "不槓")
	}

	attack := simpleBestDiscardTile(pi)
	if attack < 0 {
		return nil, fmt.Errorf("原版沒有推薦")
	}
	risks := t.analysisTilesRisk()
	danger := benchDanger(risks)
	defence := risks.mixedRiskTable().getBestDefenceTile(pi.HandTiles34)
	info := &benchInfo{Attack: benchName(attack), Defence: benchName(defence), Danger: danger, Shanten: shanten}

	tile := attack
	if danger && defence >= 0 && shanten >= 1 {
		tile = defence
		if defence != attack {
			fill = append(fill, "攻守：沒聽牌選防守推薦")
		}
	} else if danger && defence >= 0 && defence != attack {
		fill = append(fill, "攻守：聽牌選進攻推薦")
	}

	if reach := benchFind(can, "reach"); reach != nil && shanten == 0 {
		// 這張是第一列；看那一列的立直點數
		_, results, _ := util.CalculateShantenWithImproves14(pi)
		first := results[0]
		info.Point = first.Result13.MixedRoundPoint
		for i := range reach.Candidates {
			reach.Candidates[i].Type = "dahai"
		}
		if first.DiscardTile == tile && first.Result13.RiichiPoint > 0 && benchCut(reach.Candidates, tile) != nil {
			t.plan = tile
			r13 := first.Result13
			if r13.FuritenRate == 0 && r13.DamaPoint >= 5200 && r13.DamaWaits.AllCount() == r13.Waits.AllCount() {
				fill = append(fill, "立直：它提示默聽也夠大")
			} else {
				fill = append(fill, "立直")
			}
			return t.answer(&benchAction{Type: "reach"}, fill, info), nil
		}
		fill = append(fill, "不立直：立直點數是 0")
	}
	cut := benchCut(can, tile)
	if cut == nil {
		return nil, fmt.Errorf("推薦的 %s 不能切", benchName(tile))
	}
	return t.answer(cut, fill, info), nil
}

// 別家打牌後
func (t *benchTable) claim(can []benchAction) (*benchReply, error) {
	pi := t.newModelPlayerInfo()
	pass := benchFind(can, "none")
	now := util.CalculateShantenWithImproves13(pi)
	if win := benchFind(can, "hora"); win != nil {
		tile, _ := benchTile(win.Pai)
		if _, ok := now.Waits[tile]; ok && now.Shanten == 0 {
			return t.answer(win, nil, nil), nil
		}
		return t.answer(win, []string{"和牌：不在它列出的進張"}, nil), nil
	}
	fill := []string{}
	if benchFind(can, "daiminkan") != nil {
		fill = append(fill, "不槓")
	}
	var pai string
	allowChi := false
	for _, a := range can {
		if a.Type == "chi" || a.Type == "pon" {
			pai = a.Pai
			allowChi = allowChi || a.Type == "chi"
		}
	}
	if pai == "" {
		return t.answer(pass, fill, nil), nil
	}
	tile, red := benchTile(pai)
	shanten, results, _ := util.CalculateMeld(pi, tile, red, allowChi)
	danger := benchDanger(t.analysisTilesRisk())
	info := &benchInfo{Shanten: now.Shanten, Danger: danger}
	if len(results) == 0 {
		return t.answer(pass, append(fill, "不吃碰：叫了沒有能切的牌"), info), nil
	}
	best := results[0]
	info.Call = benchName(best.OpenTiles[0]) + benchName(best.OpenTiles[1]) + ">" + benchName(best.DiscardTile)
	info.Point = best.Result13.MixedRoundPoint

	why := ""
	switch {
	case danger && shanten >= 1:
		why = "不吃碰：有人可能聽牌、叫了也沒聽"
	case shanten < now.Shanten:
		if shanten == 0 && best.LeftDrawTilesCount > 0 && best.LeftDrawTilesCount <= 16 {
			why = "吃碰：它提示考慮型聽"
		} else if best.Result13.MixedRoundPoint > 0 {
			why = "吃碰：向聽前進、局收支是正的"
		} else {
			why = "不吃碰：局收支不是正的"
		}
	case shanten == 0 && now.Shanten == 0 && best.Result13.MixedRoundPoint > now.MixedRoundPoint:
		why = "吃碰：一樣聽牌、局收支變高"
	default:
		why = "不吃碰：沒有比較好"
	}
	fill = append(fill, why)
	if strings.HasPrefix(why, "不") {
		return t.answer(pass, fill, info), nil
	}
	// 介面把用赤五的吃法排在前面；赤牌放進副露，手上留普通的
	want := []int{best.OpenTiles[0], best.OpenTiles[1]}
	sort.Ints(want)
	for i := range can {
		a := &can[i]
		if a.Type != "chi" && a.Type != "pon" {
			continue
		}
		x, _ := benchTile(a.Consumed[0])
		y, _ := benchTile(a.Consumed[1])
		got := []int{x, y}
		sort.Ints(got)
		if got[0] == want[0] && got[1] == want[1] {
			t.plan = best.DiscardTile
			return t.answer(a, fill, info), nil
		}
	}
	// 介面沒有給這種吃法
	return nil, fmt.Errorf("推薦的吃碰 %s 不能叫", info.Call)
}

func benchServe() {
	out := bufio.NewWriter(os.Stdout)
	// 原版會往標準輸出印字，全部丟掉；數量對不起來時改成直接出錯（原版的除錯模式），才不會錯了還繼續算
	if null, err := os.OpenFile(os.DevNull, os.O_WRONLY, 0); err == nil {
		os.Stdout = null
	}
	color.Output = ioutil.Discard
	debugMode = true

	t := newBenchTable()
	in := bufio.NewReaderSize(os.Stdin, 1<<20)
	for {
		line, err := in.ReadBytes('\n')
		if len(line) > 1 {
			var e benchEvent
			if er := json.Unmarshal(line, &e); er != nil {
				t.broken = er
			} else if e.Type == "request_action" {
				var r *benchReply
				er := t.broken
				if er == nil {
					r, er = t.decide(e.Possible)
				}
				if er != nil {
					r = &benchReply{Type: "error", Message: er.Error()}
				}
				r.Seq = e.Seq
				b, _ := json.Marshal(r)
				out.Write(b)
				out.WriteByte('\n')
				out.Flush()
			} else {
				if e.Type == "start_game" || e.Type == "start_kyoku" {
					t.broken = nil
				}
				if t.broken == nil {
					t.broken = t.on(e)
				}
			}
		}
		if err != nil {
			return
		}
	}
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "--cli" {
		os.Args = append(os.Args[:1], os.Args[2:]...)
		upstreamMain()
		return
	}
	benchServe()
}
