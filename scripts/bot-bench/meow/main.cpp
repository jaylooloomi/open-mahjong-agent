// 轉接第 3 個專案 fight5566jay/MeowCaTS_1.0 的入口（取代它的 _MctsPlayer.cpp／GameBridge／Socket，不碰網路）。
// 每行一題，全是空白分隔的整數；回一行答案：
//   throw <手牌34> <副露數> {類型 牌}… <看不到的張數34> <可摸張數> <禁打數> {牌}…            → 牌編號
//   kong  <同上，沒有禁打>                                                                      → 0 不槓｜1 牌 暗槓｜2 牌 加槓
//   meld  <同上，沒有禁打> <牌> <能吃> <能明槓>                                                 → pass|left|middle|right|pong|kong
// 副露類型：0 吃（牌＝最小那張）1 碰 2 明槓 3 暗槓。牌編號 0..33 跟它的 Tile 編號一致（三門數牌＋七種字牌）。
#include <algorithm>
#include <iostream>
#include <sstream>
#include <string>
#include "MctsLibrary/MctsPlayer.h"

class Player : public MctsPlayer {
public:
	// 它的建構子沒有設定這個索引（未初始化就拿去當陣列索引，g++ -O2 會當掉）
	Player() { m_iCurrentMctsListIndex = 0; }

	// 跟 askThrow 相同，只多一步：吃碰後不能打的牌先從候選拿掉（它的程式不知道這條規則）
	Tile throwTileAvoiding(const std::vector<int>& forbidden)
	{
		m_iDrawCount = DrawCountTable::getDrawCount(m_oPlayerTile.getMinLack(), m_oRemainTile.getRemainDrawNumber() / PLAYER_COUNT);
		for (bool merge : { m_oConfig.m_bMergeAloneTile, false }) {
			m_vLegalMoves = Mcts_t::getLegalMoves(m_oPlayerTile, m_oRemainTile, false, false, merge);
			std::vector<Move> kept;
			for (const Move& m : m_vLegalMoves)
				if (std::find(forbidden.begin(), forbidden.end(), (int)m.getTargetTile()) == forbidden.end()) kept.push_back(m);
			if (!kept.empty()) { m_vLegalMoves = kept; break; }
		}
		if (m_vLegalMoves.size() == 1) return m_vLegalMoves[0].getTargetTile();
		if (m_oConfig.m_uiMctsThreadCount > 0) runMcts_multiThread(); else runMcts();
		reset();
		return getBestMove().getTargetTile();
	}

	MoveType bestMeld(const Tile& t, bool eat, bool kong) { return getBestMeldMove(t, eat, kong); }
};

static void readState(std::istream& in, PlayerTile& hand, RemainTile_t& remain)
{
	HandTile_t concealed;
	int n, type, tile;
	for (int i = 0; i < 34; i++) { in >> n; while (n-- > 0) concealed.putTile(Tile(i)); }
	std::vector<MeldTile> melds;
	in >> n;
	while (n-- > 0) {
		in >> type >> tile;
		static const MeldType kinds[] = { MeldType::Meld_EatLeft, MeldType::Meld_Pong, MeldType::Meld_Kong, MeldType::Meld_DarkKong };
		melds.emplace_back(Tile(tile), kinds[type]);
	}
	hand = PlayerTile(concealed, melds);
	std::string counts;
	for (int i = 0; i < 34; i++) { in >> n; counts += (char)('0' + n); }
	remain = RemainTile_t(counts, RemainTileType::Type_Playing);
	in >> n; // 可摸張數：直接用桌上看得到的數字
	remain.decreaseRemainDrawCount(remain.getRemainDrawNumber() - n);
}

int main()
{
	TileGroup::g_bFirstInit = true;
	MinLackTable_old::makeTable(MJGameType2::MJGameType_16);
	ExplorationTermTable::makeTable();
	Player player;
	std::cout << "ready" << std::endl;
	std::string line;
	while (std::getline(std::cin, line)) {
		std::istringstream in(line);
		std::string op;
		in >> op;
		PlayerTile hand;
		RemainTile_t remain;
		readState(in, hand, remain);
		player.resetup(hand, remain);
		if (op == "throw") {
			int n;
			in >> n;
			std::vector<int> forbidden(n);
			for (int& t : forbidden) in >> t;
			std::cout << (int)player.throwTileAvoiding(forbidden) << std::endl;
		} else if (op == "kong") {
			auto best = player.askDarkKongOrUpgradeKong();
			if (best.first == MoveType::Move_DarkKong) std::cout << "1 " << (int)best.second << std::endl;
			else if (best.first == MoveType::Move_UpgradeKong) std::cout << "2 " << (int)best.second << std::endl;
			else std::cout << "0" << std::endl;
		} else {
			int tile, eat, kong;
			in >> tile >> eat >> kong;
			switch (player.bestMeld(Tile(tile), eat, kong)) {
			case MoveType::Move_EatLeft: std::cout << "left" << std::endl; break;
			case MoveType::Move_EatMiddle: std::cout << "middle" << std::endl; break;
			case MoveType::Move_EatRight: std::cout << "right" << std::endl; break;
			case MoveType::Move_Pong: std::cout << "pong" << std::endl; break;
			case MoveType::Move_Kong: std::cout << "kong" << std::endl; break;
			default: std::cout << "pass" << std::endl;
			}
		}
	}
	return 0;
}
