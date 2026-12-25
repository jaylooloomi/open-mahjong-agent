// 用 mahjong-helper（MIT）原版算標準答案。放到它的 oracle/ 資料夾再跑：go run ./oracle < cases.jsonl > answers.jsonl
package main

import (
	"bufio"
	"encoding/json"
	"os"
	"sort"

	"github.com/EndlessCheng/mahjong-helper/util"
	"github.com/EndlessCheng/mahjong-helper/util/model"
)

type query struct {
	Turns     int   `json:"turns"`
	Safe      []int `json:"safe"`
	Left      []int `json:"left"`
	Dora      []int `json:"dora"`
	RoundWind int   `json:"roundWind"`
	SeatWind  int   `json:"seatWind"`
	River     []int `json:"river"`
	Waits     []int `json:"waits"`
	Melds     int   `json:"melds"`
	Open      bool  `json:"open"`
	Cuts      []int `json:"cuts"`
	At        int   `json:"at"`
	Hand      []int `json:"hand"`
}

type answer struct {
	Risk    []float64 `json:"risk"`
	Tenpai  float64   `json:"tenpai"`
	Win     float64   `json:"win"`
	Shanten int       `json:"shanten"`
	Waits   []int     `json:"waits"`
}

func main() {
	in := bufio.NewScanner(os.Stdin)
	in.Buffer(make([]byte, 1<<20), 1<<20)
	out := bufio.NewWriter(os.Stdout)
	defer out.Flush()
	for in.Scan() {
		var q query
		if err := json.Unmarshal(in.Bytes(), &q); err != nil {
			panic(err)
		}
		safe := make([]bool, 34)
		for i, s := range q.Safe {
			safe[i] = s == 1
		}
		a := answer{Waits: []int{}}
		a.Risk = util.CalculateRiskTiles34(q.Turns, safe, q.Left, q.Dora, q.RoundWind, q.SeatWind)
		melds := []*model.Meld{}
		for i := 0; i < q.Melds; i++ {
			t := model.MeldTypeAnkan
			if q.Open && i == 0 {
				t = model.MeldTypePon
			}
			melds = append(melds, &model.Meld{MeldType: t})
		}
		a.Tenpai = util.CalcTenpaiRate(melds, q.Cuts, []int{q.At})
		w := util.Waits{}
		for _, k := range q.Waits {
			w[k] = q.Left[k]
		}
		a.Win = util.CalculateAvgAgariRate(w, &model.PlayerInfo{DiscardTiles: q.River, DoraTiles: q.Dora})
		s, waits := util.CalculateShantenAndWaits13(q.Hand, q.Left)
		a.Shanten = s
		for k, n := range waits {
			if n > 0 {
				a.Waits = append(a.Waits, k)
			}
		}
		sort.Ints(a.Waits)
		b, _ := json.Marshal(map[string]interface{}{"q": json.RawMessage(append([]byte{}, in.Bytes()...)), "a": a})
		out.Write(b)
		out.WriteByte('\n')
	}
}
