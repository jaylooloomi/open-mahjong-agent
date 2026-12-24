// MeowCaTS_1.0 的無網路進入點：直接呼叫它的 FlatMCPlayer／MctsPlayer，不碰 socket、不寫檔。
// 一行問（JSON，state 是 translate.mjs 產生的一串數字）、一行答。編譯見 build.sh。
//   flat  FlatMCPlayer（repo 的 config.ini 預設：[AI] GodMoveSampling = 1）
//   mcts  MctsPlayer（論文主角；吃碰照它的設定 UseFlatMCMeld = 1 用平坦抽樣）
// 它的程式沒有「宣告聽牌」；能胡一定胡是它的預設（askWin 回 true）。宣告由我們補：打的那張能宣告就宣告。
#include <chrono>
#include <iostream>
#include <memory>
#include <set>
#include <sstream>
#include "MctsLibrary/MctsPlayer.h"
#include "SamplingLibrary/FlatMCPlayer.h"

using namespace std;

static string field(const string& line, const string& name) {
	const string key = "\"" + name + "\":\"";
	size_t a = line.find(key);
	if (a == string::npos) throw runtime_error("missing " + name);
	a += key.size();
	return line.substr(a, line.find('"', a) - a);
}

static vector<vector<int>> parse(const string& s) {
	vector<vector<int>> out;
	stringstream parts(s);
	string part;
	while (getline(parts, part, ';')) {
		stringstream ss(part);
		vector<int> v;
		int x;
		while (ss >> x) v.push_back(x);
		out.push_back(v);
	}
	return out;
}

struct Options {
	set<int> discard, ready, selfKong;
	bool win = false, pong = false, kong = false, eat[3] = { false, false, false };
};

static string reply(const string& t, int k = -1, bool ready = false) {
	string s = "{\"t\":\"" + t + "\"";
	if (t == "chow") s += ",\"base\":" + to_string(k);
	else if (k >= 0) s += ",\"k\":" + to_string(k);
	if (ready) s += ",\"ready\":true";
	return s;
}

static string decide(BasePlayer& player, const string& state) {
	auto v = parse(state);
	const bool response = v[0][0] == 1;
	const int drawable = v[0][1], last = v[0][2];
	Options o;
	for (size_t i = 0; i + 3 <= v[4].size(); i += 3) {
		const int type = v[4][i], k = v[4][i + 1];
		if (type == 0) { o.discard.insert(k); if (v[4][i + 2]) o.ready.insert(k); }
		else if (type == 1) o.win = true;
		else if (type == 2) o.selfKong.insert(k);
		else if (type == 3) o.pong = true;
		else if (type == 4) o.kong = true;
		else if (type >= 5 && type <= 7) o.eat[type - 5] = true;
	}
	if (o.win) return reply("win");

	PlayerTile hand;
	for (int k = 0; k < 34; k++) for (int i = 0; i < v[1][k]; i++) hand.putTileToHandTile(Tile(k));
	static const MeldType types[] = { MeldType::Meld_EatRight, MeldType::Meld_EatMiddle, MeldType::Meld_EatLeft, MeldType::Meld_Pong, MeldType::Meld_Kong, MeldType::Meld_DarkKong };
	vector<MeldTile> melds;
	for (size_t i = 0; i + 1 < v[3].size(); i += 2) melds.emplace_back(Tile(v[3][i + 1]), types[v[3][i]]);
	RemainTile_t remain(RemainTileType::Type_Playing);
	for (int k = 0; k < 34; k++) if (v[2][k] < 4) remain.popTile(Tile(k), 4 - v[2][k], false);
	remain.decreaseRemainDrawCount(remain.getRemainDrawNumber() - drawable);
	player.m_oPlayerTile = PlayerTile(hand.getHandTile(), melds);
	player.m_oRemainTile = remain;

	if (response) {
		if (!o.pong && !o.kong && !o.eat[0] && !o.eat[1] && !o.eat[2]) return reply("pass");
		// 跟它的主程式一樣依槓、碰、吃的順序問；選了規則不給的就當作過
		const bool canEat = o.eat[0] || o.eat[1] || o.eat[2];
		if (o.kong && player.askKong(Tile(last))) return reply("kong");
		if (o.pong && player.askPong(Tile(last), canEat, o.kong)) return reply("pung");
		if (canEat) {
			MoveType m = player.askEat(Tile(last));
			if (m == MoveType::Move_EatLeft && o.eat[0]) return reply("chow", last);
			if (m == MoveType::Move_EatMiddle && o.eat[1]) return reply("chow", last - 1);
			if (m == MoveType::Move_EatRight && o.eat[2]) return reply("chow", last - 2);
		}
		return reply("pass");
	}
	if (!o.selfKong.empty()) {
		auto kong = player.askDarkKongOrUpgradeKong();
		if (kong.first != MoveType::Move_Pass && o.selfKong.count((int)kong.second)) return reply("selfkong", (int)kong.second);
	}
	int k = o.discard.size() == 1 ? *o.discard.begin() : (int)player.askThrow();
	if (!o.discard.count(k)) {
		// 剛吃碰完不能打的牌：它的程式沒有這條規則，改在允許的牌裡用它的平坦抽樣挑勝率最高的
		vector<Tile> allowed;
		for (int t : o.discard) allowed.push_back(Tile(t));
		k = (int)GodMoveSampling_v3(player.m_oPlayerTile, player.m_oRemainTile).throwTile_detail(allowed).front().m_oAction.getTargetTile();
	}
	return reply("discard", k, o.ready.count(k) > 0);
}

int main() {
	ios::sync_with_stdio(false);
	ostream out(cout.rdbuf());
	cout.rdbuf(cerr.rdbuf()); // 它的除錯訊息不要混進回應
	TileGroup::g_bFirstInit = true;
	MinLackTable_old::makeTable(MJGameType2::MJGameType_16);
	unique_ptr<FlatMCPlayer> flat;
	unique_ptr<MctsPlayer> mcts;
	string line;
	while (getline(cin, line)) {
		auto start = chrono::steady_clock::now();
		string res;
		try {
			string bot = field(line, "bot");
			bot = bot.substr(0, 4); // -tenth 只差在工作目錄的 config.ini
			const string state = field(line, "state");
			if (bot == "flat") {
				if (!flat) flat = make_unique<FlatMCPlayer>();
				res = decide(*flat, state);
			}
			else if (bot == "mcts") {
				if (!mcts) mcts = make_unique<MctsPlayer>();
				res = decide(*mcts, state);
			}
			else throw runtime_error("unknown bot");
		}
		catch (const exception& e) { res = string("{\"error\":\"") + e.what() + "\""; }
		const double ms = chrono::duration<double, milli>(chrono::steady_clock::now() - start).count();
		out << res << ",\"ms\":" << ms << "}\n" << flush;
	}
	return 0;
}
