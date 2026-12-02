'use strict';

// Bộ kỹ năng theo NGHỀ (Mô hình A). Mỗi nghề: 1 đòn cơ bản Ngũ Hành (ô 1, tự gán) + 6 kỹ năng chủ động.
// `tier` = số thứ tự cảnh giới tối thiểu để lĩnh hội (mở dần). `linhCan: 'ANY'`: mọi linh căn đều dùng được,
// linh căn chỉ ấn hệ lên đòn đánh (xem src/skills/root-imbue.js). `vfxByRoot`: hình hiệu ứng đổi theo hệ.
// Hình ảnh tái dùng asset của các kỹ năng cũ.

const PROFESSIONS = Object.freeze({
  MELEE: { name: 'Chiến Binh', weaponKinds: ['blade', 'sword', 'spear'], type: 'PHYS', scalingStat: 'str', lineOfSight: false },
  ARCHER: { name: 'Cung Thủ', weaponKinds: ['bow', 'crossbow'], type: 'PHYS', scalingStat: 'agi', lineOfSight: true },
  MAGE: { name: 'Pháp Sư', weaponKinds: ['staff', 'wand', 'book'], type: 'MAGIC', scalingStat: 'ene', lineOfSight: true },
});

// [code, tên, icon, tier, satThuong, range, dienRong, mp, hồi chiêu (giây), extra]
const KITS = {
  MELEE: {
    basic: ['NGU_HANH_MELEE', 'Ngũ Hành Kiếm', '⚔️', 3, 'slash', './assets/skills/bank-v1/ngu_hanh_kich.png'],
    skills: [
      ['CB_LIET_NGUYET', 'Liệt Nguyệt Trảm', '🌙', 1, 1.15, 3, 2, 6, 4, { vfxForm: 'crescent', img: './assets/skills/bank-v1/van_kim_tram.png', moTa: 'Chém vòng cung, quét các mục tiêu quanh đích.' }],
      ['CB_BACH_BO', 'Bách Bộ Thương', '🔱', 1, 1.3, 5, 0, 6, 4, { vfxForm: 'piercing-thrust', img: './assets/skills/bank-v1/phong_nhan.png', moTa: 'Đâm thẳng từ xa, sát thương đơn mục tiêu cao.' }],
      ['CB_THIET_HO', 'Thiết Hộ Thể', '🛡️', 2, 0, 1, 0, 10, 14, { img: './assets/skills/bank-v1/thiet_ho.png', effect: 'shield', effectVal: 15, thoiGianBuff: 8, moTa: 'Tạo khiên hấp thụ 15% sinh lực tối đa trong 8 giây.' }],
      ['CB_PHA_GIAP', 'Phá Giáp Kích', '🗡️', 3, 1.35, 3, 0, 10, 8, { vfxForm: 'shatter', img: './assets/skills/bank-v1/pha_giap.png', effect: 'armor_break', effectVal: 1, thoiGianBuff: 3, moTa: 'Đập vỡ giáp, mục tiêu giảm phòng thủ 3 giây.' }],
      ['CB_CHIEN_Y', 'Chiến Ý Bộc Phát', '🔥', 4, 0, 1, 0, 12, 18, { img: './assets/skills/bank-v1/kim_cuong_chien_y.png', effect: 'buff_atk', effectVal: 25, thoiGianBuff: 6, moTa: 'Tăng 25% công kích trong 6 giây.' }],
      ['CB_VAN_KIEM', 'Vạn Kiếm Quy Tông', '🗡️', 5, 1.8, 4, 3, 18, 16, { vfxForm: 'mountain-slam', img: './assets/skills/bank-v1/bach_kiem_tran.png', moTa: 'Tuyệt kỹ: vạn kiếm giáng xuống vùng rộng.' }],
      ['CB_LUOT_BO', 'Lướt Bộ Áp Sát', '💨', 2, 0, 1, 0, 8, 14, { img: './assets/skills/bank-v1/luu_van_khinh_bo.png', effect: 'buff_spd', effectVal: 60, thoiGianBuff: 4, moTa: 'Lướt nhanh, tăng 60% tốc độ di chuyển trong 4 giây để áp sát đối thủ.' }],
    ],
  },
  ARCHER: {
    basic: ['NGU_HANH_ARCHER', 'Ngũ Hành Khí Tiễn', '🏹', 10, 'arrow', './assets/skills/bank-v1/kim_tien_lien_xa.png'],
    skills: [
      ['CT_LIEN_CHAU', 'Liên Châu Tiễn', '🏹', 1, 1.15, 10, 0, 6, 4, { vfxForm: 'arrow-volley', img: './assets/skills/bank-v1/thien_nhan_pha_khong.png', moTa: 'Bắn liên tiếp nhiều mũi tên vào mục tiêu.' }],
      ['CT_XUYEN_PHONG', 'Xuyên Phong Tiễn', '🎯', 1, 1.3, 14, 0, 6, 5, { vfxForm: 'arrow', vfxByRoot: true, img: './assets/skills/bank-v1/phong_lieu.png', moTa: 'Mũi tên tầm xa, đổi dạng theo linh căn.' }],
      ['CT_PHA_GIAP', 'Phá Giáp Tiễn', '🎯', 2, 1.25, 12, 0, 10, 8, { vfxForm: 'crossbow-bolt', img: './assets/skills/bank-v1/tho_giap.png', effect: 'armor_break', effectVal: 1, thoiGianBuff: 3, moTa: 'Tên xuyên giáp, mục tiêu giảm phòng thủ 3 giây.' }],
      ['CT_PHONG_HANH', 'Phong Hành Bộ', '💨', 3, 0, 1, 0, 10, 16, { img: './assets/skills/bank-v1/phong_bo.png', effect: 'buff_spd', effectVal: 25, thoiGianBuff: 6, moTa: 'Tăng 25% tốc độ di chuyển trong 6 giây để giữ khoảng cách.' }],
      ['CT_TAN_HOA', 'Tán Hoa Tiễn', '🌸', 4, 1.2, 10, 2, 12, 10, { vfxForm: 'arrow-volley', img: './assets/skills/bank-v1/bach_hoa_lao.png', moTa: 'Mưa tên tỏa ra quanh mục tiêu.' }],
      ['CT_THIEN_TIEN', 'Thiên Tiễn Vũ', '☄️', 5, 1.7, 12, 3, 18, 16, { vfxForm: 'arrow-volley', img: './assets/skills/bank-v1/hoa_vu_luu_tinh.png', moTa: 'Tuyệt kỹ: trận mưa tên phủ vùng rộng.' }],
    ],
  },
  MAGE: {
    basic: ['NGU_HANH_MAGE', 'Ngũ Hành Khí', '🔮', 9, 'fireball', './assets/skills/bank-v1/thanh_tam.png'],
    skills: [
      ['PS_LINH_QUANG', 'Linh Quang Đạn', '🔮', 1, 1.2, 9, 0, 6, 4, { vfxForm: 'fireball', img: './assets/skills/bank-v1/xich_diem_chi.png', moTa: 'Phóng linh đạn vào mục tiêu.' }],
      ['PS_LINH_BAO', 'Linh Bạo', '💥', 1, 1.1, 8, 2, 8, 5, { vfxForm: 'starburst', img: './assets/skills/bank-v1/hoa_cau.png', moTa: 'Nổ linh khí quanh mục tiêu.' }],
      ['PS_KET_GIOI', 'Kết Giới', '🔰', 2, 0, 1, 0, 12, 16, { img: './assets/skills/bank-v1/u_hon_ket_gioi.png', effect: 'shield', effectVal: 20, thoiGianBuff: 8, moTa: 'Dựng kết giới hấp thụ 20% sinh lực tối đa trong 8 giây.' }],
      ['PS_TU_KHI', 'Tụ Khí Hồi Nguyên', '🌀', 3, 0, 1, 0, 0, 20, { img: './assets/skills/bank-v1/cam_lo_hoi_sinh.png', effect: 'restore_mp', effectVal: 30, moTa: 'Hồi 30 linh lực.' }],
      ['PS_NGUNG_LINH', 'Ngưng Linh Trận', '🌀', 4, 1.25, 8, 3, 14, 12, { vfxForm: 'starburst', vfxByRoot: true, img: './assets/skills/bank-v1/bang_lien_tran.png', effect: 'slow', effectVal: 20, thoiGianBuff: 2, moTa: 'Trận pháp làm chậm vùng mục tiêu, đổi dạng theo linh căn.' }],
      ['PS_THIEN_DIA', 'Thiên Địa Pháp Tướng', '🌌', 5, 1.9, 9, 3, 20, 18, { vfxForm: 'starburst', vfxByRoot: true, img: './assets/skills/bank-v1/thien_tinh_giang_the.png', moTa: 'Tuyệt kỹ: pháp tướng hệ linh căn giáng xuống vùng rộng.' }],
    ],
  },
};

// 27 kỹ năng Trấn Phái riêng biệt: 3 nghề × 9 linh căn (không trùng lặp).
// [code, tên, icon, tier, satThuong, range, dienRong, mp, hồi chiêu, extra]
const SIGNATURE_SKILLS = {
  MELEE: {
    KIM: ['CB_KIM_PHA', 'Kim Cang Phá Trận', '⚔️', 3, 1.55, 3, 2, 12, 10, { vfxForm: 'slash', img: './assets/skills/bank-v1/kim_kich.png', moTa: 'Trấn phái Kim: chém kim khí sắc bén, xuyên giáp mục tiêu.' }],
    MOC: ['CB_MOC_HOI', 'Thanh Mộc Hộ Thân', '🌿', 3, 1.25, 3, 1, 12, 12, { vfxForm: 'crescent', img: './assets/skills/bank-v1/moc_duong.png', effect: 'heal', effectVal: 0, effectValPct: 0.18, moTa: 'Trấn phái Mộc: chém sinh lực, hồi 18% máu cho bản thân.' }],
    THUY: ['CB_THUY_NGUNG', 'Hàn Băng Trảm', '❄️', 3, 1.45, 3, 2, 12, 10, { vfxForm: 'crescent', img: './assets/skills/bank-v1/han_tri.png', effect: 'slow', effectVal: 25, thoiGianBuff: 3, moTa: 'Trấn phái Thủy: hàn khí làm chậm mục tiêu 3 giây.' }],
    HOA: ['CB_HOA_LIET', 'Liệt Hỏa Phần Thiên', '🔥', 3, 1.65, 3, 2, 14, 11, { vfxForm: 'mountain-slam', img: './assets/skills/bank-v1/phan_thien.png', moTa: 'Trấn phái Hỏa: bổ đao rực lửa, sát thương diện rộng.' }],
    THO: ['CB_THO_CHAN', 'Hoàng Thổ Chấn Địa', '🪨', 3, 1.5, 3, 3, 13, 12, { vfxForm: 'shatter', img: './assets/skills/bank-v1/dia_chan_lien_hoan.png', effect: 'armor_break', effectVal: 1, thoiGianBuff: 3, moTa: 'Trấn phái Thổ: chấn động mặt đất, phá giáp diện rộng.' }],
    LOI: ['CB_LOI_PHAT', 'Lôi Đình Nhất Kích', '⚡', 3, 1.7, 4, 1, 14, 10, { vfxForm: 'piercing-thrust', img: './assets/skills/bank-v1/loi_kich.png', moTa: 'Trấn phái Lôi: xung kích sấm sét tốc độ cao.' }],
    PHONG: ['CB_PHONG_CUONG', 'Cuồng Phong Liên Trảm', '🌪️', 3, 1.45, 4, 2, 12, 9, { vfxForm: 'crescent', img: './assets/skills/bank-v1/phong_liet_tram.png', effect: 'buff_spd', effectVal: 20, thoiGianBuff: 5, moTa: 'Trấn phái Phong: chém lốc xoáy và tăng tốc độ.' }],
    QUANG: ['CB_QUANG_THANH', 'Thánh Quang Trảm', '✨', 3, 1.55, 4, 2, 13, 11, { vfxForm: 'slash', img: './assets/skills/bank-v1/quang_dao.png', effect: 'cleanse', effectVal: 1, moTa: 'Trấn phái Quang: chém ánh sáng, hóa giải 1 hiệu ứng xấu.' }],
    AM: ['CB_AM_HON', 'U Minh Đoạt Hồn', '🌑', 3, 1.6, 3, 2, 14, 11, { vfxForm: 'shatter', img: './assets/skills/bank-v1/da_anh_tram.png', moTa: 'Trấn phái Ám: hắc khí ăn mòn, gây sát thương chí mạng.' }],
  },
  ARCHER: {
    KIM: ['CT_KIM_TIEN', 'Phá Kim Lưu Tinh', '🏹', 3, 1.55, 13, 0, 12, 10, { vfxForm: 'crossbow-bolt', img: './assets/skills/bank-v1/kim_luan.png', effect: 'armor_break', effectVal: 1, thoiGianBuff: 3, moTa: 'Trấn phái Kim: mũi tên xuyên kim phá giáp.' }],
    MOC: ['CT_MOC_DAY', 'Đằng Mộc Triền Tiễn', '🌿', 3, 1.35, 12, 2, 12, 11, { vfxForm: 'arrow-volley', img: './assets/skills/bank-v1/re_moc.png', effect: 'slow', effectVal: 25, thoiGianBuff: 3, moTa: 'Trấn phái Mộc: tên dây leo trói chân làm chậm mục tiêu.' }],
    THUY: ['CT_THUY_BANG', 'Băng Phách Hàn Tiễn', '❄️', 3, 1.45, 13, 2, 12, 10, { vfxForm: 'arrow', img: './assets/skills/bank-v1/bang_tien.png', effect: 'slow', effectVal: 30, thoiGianBuff: 3, moTa: 'Trấn phái Thủy: tên băng giá làm chậm sâu.' }],
    HOA: ['CT_HOA_PHUNG', 'Hỏa Phụng Liêu Nguyên', '🔥', 3, 1.65, 12, 3, 14, 12, { vfxForm: 'arrow-volley', img: './assets/skills/bank-v1/cuu_diem_phan_khong.png', moTa: 'Trấn phái Hỏa: mưa tên lửa thiêu đốt vùng rộng.' }],
    THO: ['CT_THO_THACH', 'Nham Thạch Trọng Tiễn', '🪨', 3, 1.6, 11, 2, 13, 11, { vfxForm: 'crossbow-bolt', img: './assets/skills/bank-v1/tho_kich.png', moTa: 'Trấn phái Thổ: tiễn nặng như núi, sát thương bùng nổ.' }],
    LOI: ['CT_LOI_QUANG', 'Lôi Quang Truy Ảnh', '⚡', 3, 1.65, 14, 0, 14, 9, { vfxForm: 'arrow', img: './assets/skills/bank-v1/tu_dien_xuyen_tam.png', moTa: 'Trấn phái Lôi: tên sét tầm cực xa, gần như tức thời.' }],
    PHONG: ['CT_PHONG_VU', 'Tật Phong Liên Vũ', '🌪️', 3, 1.45, 12, 2, 12, 9, { vfxForm: 'arrow-volley', img: './assets/skills/bank-v1/loan_phong.png', effect: 'buff_spd', effectVal: 25, thoiGianBuff: 5, moTa: 'Trấn phái Phong: bắn bão tên và tăng tốc độ.' }],
    QUANG: ['CT_QUANG_MINH', 'Quang Minh Thần Tiễn', '✨', 3, 1.55, 14, 1, 13, 10, { vfxForm: 'arrow', img: './assets/skills/bank-v1/tinh_quang_thich.png', effect: 'cleanse', effectVal: 1, moTa: 'Trấn phái Quang: tiễn ánh sáng xuyên tà, giải 1 bất lợi.' }],
    AM: ['CT_AM_ANH', 'Ám Ảnh Độc Tiễn', '🌑', 3, 1.6, 13, 1, 13, 10, { vfxForm: 'crossbow-bolt', img: './assets/skills/bank-v1/am_thich.png', moTa: 'Trấn phái Ám: mũi tên bóng tối ăn mòn sinh lực.' }],
  },
  MAGE: {
    KIM: ['PS_KIM_KIEM', 'Vạn Kim Kiếm Trận', '⚔️', 3, 1.6, 9, 3, 14, 11, { vfxForm: 'starburst', img: './assets/skills/bank-v1/bach_kiem_tran.png', moTa: 'Trấn phái Kim: triệu hồi kiếm trận kim khí cắt nát vùng.' }],
    MOC: ['PS_MOC_SINH', 'Khô Mộc Phùng Xuân', '🌿', 3, 1.25, 9, 3, 14, 13, { vfxForm: 'starburst', img: './assets/skills/bank-v1/sinh_truong.png', effect: 'heal', effectVal: 0, effectValPct: 0.22, moTa: 'Trấn phái Mộc: pháp trận sinh mệnh, vừa công vừa hồi 22% HP.' }],
    THUY: ['PS_THUY_LONG', 'Thủy Long Băng Phong', '❄️', 3, 1.5, 9, 3, 14, 11, { vfxForm: 'starburst', img: './assets/skills/bank-v1/cuu_thien_bang.png', effect: 'slow', effectVal: 30, thoiGianBuff: 3, moTa: 'Trấn phái Thủy: thủy long đóng băng làm chậm diện rộng.' }],
    HOA: ['PS_HOA_VAN', 'Phần Thiên Hỏa Hải', '🔥', 3, 1.75, 9, 3, 16, 12, { vfxForm: 'fireball', img: './assets/skills/bank-v1/hoa_vuc.png', moTa: 'Trấn phái Hỏa: biển lửa thiêu rụi mọi mục tiêu.' }],
    THO: ['PS_THO_NGUC', 'Địa Ngục Nham Bạo', '🪨', 3, 1.65, 8, 3, 15, 12, { vfxForm: 'starburst', img: './assets/skills/bank-v1/thien_son_tran_nguc.png', effect: 'armor_break', effectVal: 1, thoiGianBuff: 3, moTa: 'Trấn phái Thổ: nham thạch phun trào, phá giáp diện rộng.' }],
    LOI: ['PS_LOI_PHAP', 'Cửu Tiêu Thần Lôi', '⚡', 3, 1.8, 10, 2, 16, 11, { vfxForm: 'starburst', img: './assets/skills/bank-v1/cuu_tieu_loi_kiep.png', moTa: 'Trấn phái Lôi: thiên lôi giáng thế, sát thương cực đại.' }],
    PHONG: ['PS_PHONG_BAO', 'Phong Bạo Cửu Thiên', '🌪️', 3, 1.55, 9, 3, 14, 10, { vfxForm: 'starburst', img: './assets/skills/bank-v1/cuu_tang_phong.png', effect: 'buff_spd', effectVal: 20, thoiGianBuff: 5, moTa: 'Trấn phái Phong: lốc xoáy pháp thuật và tăng tốc.' }],
    QUANG: ['PS_QUANG_CHIEU', 'Thái Dương Thần Quang', '✨', 3, 1.6, 10, 3, 15, 11, { vfxForm: 'starburst', img: './assets/skills/bank-v1/thien_quang.png', effect: 'cleanse', effectVal: 1, moTa: 'Trấn phái Quang: thánh quang phổ chiếu, hóa giải bất lợi.' }],
    AM: ['PS_AM_VUC', 'Thâm Uyên Ma Vực', '🌑', 3, 1.7, 9, 3, 16, 12, { vfxForm: 'starburst', img: './assets/skills/bank-v1/cuu_u_am_gioi.png', moTa: 'Trấn phái Ám: mở vực thẳm ma khí nuốt chửng mục tiêu.' }],
  },
};

// 27 kỹ năng BÍ TRUYỀN theo linh căn (3 nghề × 9 hệ), chỉ lĩnh hội được từ cảnh giới bậc SECRET_TIER (Nhập Thánh).
// Chỉ dùng hiệu ứng mà combat realtime xử lý cho đòn đánh trúng (hiệu ứng lên quái hoặc cleanse).
// Tranh mượn từ bank-v1 của các chiêu cũ (nhân vật có nghề không còn thấy chiêu cũ), mỗi chiêu một tranh riêng.
const SECRET_TIER = 7;
const SECRET_STATS = {
  MELEE: { range: 4, dienRong: 3, mp: 28, hoiChieu: 22 },
  ARCHER: { range: 14, dienRong: 2, mp: 28, hoiChieu: 20 },
  MAGE: { range: 10, dienRong: 4, mp: 34, hoiChieu: 24 },
};
const SECRET_ROOTS = {
  KIM: { icon: '⚔️', satThuong: 2.4, extra: { effect: 'armor_break', effectVal: 1, thoiGianBuff: 5 }, note: 'phá giáp mục tiêu 5 giây' },
  MOC: { icon: '🌿', satThuong: 2.2, extra: { effect: 'root', effectVal: 1, thoiGianBuff: 2 }, note: 'trói chân mục tiêu 2 giây' },
  THUY: { icon: '❄️', satThuong: 2.25, extra: { effect: 'slow', effectVal: 40, thoiGianBuff: 4 }, note: 'làm chậm 40% trong 4 giây' },
  HOA: { icon: '🔥', satThuong: 2.5, extra: { effect: 'burn', effectVal: 12, thoiGianBuff: 5 }, note: 'thiêu đốt mục tiêu 5 giây' },
  THO: { icon: '🪨', satThuong: 2.3, extra: { effect: 'stun', effectVal: 1, thoiGianBuff: 1.5 }, note: 'làm choáng 1,5 giây' },
  LOI: { icon: '⚡', satThuong: 2.7, extra: { effect: 'stun', effectVal: 1, thoiGianBuff: 0.8 }, note: 'sát thương cực lớn, làm choáng 0,8 giây' },
  PHONG: { icon: '🌪️', satThuong: 2.35, rangeBonus: 2, extra: {}, note: 'tầm đánh xa hơn các hệ khác' },
  QUANG: { icon: '✨', satThuong: 2.4, extra: { effect: 'cleanse', effectVal: 1 }, note: 'đồng thời giải trừ bất lợi cho bản thân' },
  AM: { icon: '🌑', satThuong: 2.45, extra: { effect: 'curse', effectVal: 25, thoiGianBuff: 5 }, note: 'nguyền rủa, giảm 25% công kích mục tiêu 5 giây' },
};
// [code, tên, tranh bank-v1, vfxForm]
const SECRET_SKILLS = {
  MELEE: {
    KIM: ['CB_BT_KIM', 'Kim Sát Thánh Kiếm', 'kim_sat_thanh', 'blade-rain'],
    MOC: ['CB_BT_MOC', 'Cổ Mộc Long Nha Trảm', 'co_moc_long_nha', 'branch'],
    THUY: ['CB_BT_THUY', 'Bắc Hải Triều Sinh Trảm', 'bac_hai_trieu_sinh', 'tide'],
    HOA: ['CB_BT_HOA', 'Phần Thiên Chiến Quyết', 'phan_thien', 'volcanic-lotus'],
    THO: ['CB_BT_THO', 'Sơn Hà Đại Thần Chùy', 'son_ha_dai_than', 'mountain-slam'],
    LOI: ['CB_BT_LOI', 'Vạn Lôi Thiên Phạt Trảm', 'van_loi_thien_phat', 'lightning-rain'],
    PHONG: ['CB_BT_PHONG', 'Cửu Tầng Phong Sát', 'cuu_tang_phong', 'nine-gales'],
    QUANG: ['CB_BT_QUANG', 'Thiên Tinh Giáng Thế', 'thien_tinh_giang_the', 'sun-column'],
    AM: ['CB_BT_AM', 'Vạn Hồn Phệ Tâm Trảm', 'van_hon_phe_tam', 'soul-drain'],
  },
  ARCHER: {
    KIM: ['CT_BT_KIM', 'Kim Vũ Thần Tiễn', 'kim_tien_lien_xa', 'arrow-volley'],
    MOC: ['CT_BT_MOC', 'Thanh Đằng Phong Thần Tiễn', 'thanh_dang_thich', 'forest'],
    THUY: ['CT_BT_THUY', 'Hàn Tinh Tuyệt Tiễn', 'han_tinh_thich', 'snowfall'],
    HOA: ['CT_BT_HOA', 'Hỏa Vũ Lưu Tinh Tiễn', 'hoa_vu_luu_tinh', 'flame-field'],
    THO: ['CT_BT_THO', 'Địa Chấn Liên Hoàn Tiễn', 'dia_chan_lien_hoan', 'quake'],
    LOI: ['CT_BT_LOI', 'Tử Điện Xuyên Tâm Tiễn', 'tu_dien_xuyen_tam', 'sky-bolt'],
    PHONG: ['CT_BT_PHONG', 'Thiên Nhận Phá Không Tiễn', 'thien_nhan_pha_khong', 'wind-blade'],
    QUANG: ['CT_BT_QUANG', 'Tinh Quang Diệt Ma Tiễn', 'tinh_quang_thich', 'light-blade'],
    AM: ['CT_BT_AM', 'Dạ Ảnh Đoạt Mệnh Tiễn', 'da_anh_tram', 'shadow-needles'],
  },
  MAGE: {
    KIM: ['PS_BT_KIM', 'Bách Kiếm Tru Tiên Trận', 'bach_kiem_tran', 'blade-rain'],
    MOC: ['PS_BT_MOC', 'Vạn Mộc Thành Lâm', 'van_moc_thanh', 'forest'],
    THUY: ['PS_BT_THUY', 'Cửu Thiên Băng Phong', 'cuu_thien_bang', 'snowfall'],
    HOA: ['PS_BT_HOA', 'Cửu Diễm Phần Không', 'cuu_diem_phan_khong', 'volcanic-lotus'],
    THO: ['PS_BT_THO', 'Thiên Sơn Trấn Ngục', 'thien_son_tran_nguc', 'stone-cage'],
    LOI: ['PS_BT_LOI', 'Cửu Tiêu Lôi Kiếp', 'cuu_tieu_loi_kiep', 'lightning-rain'],
    PHONG: ['PS_BT_PHONG', 'Bạo Phong Tuyệt Vực', 'bao_phong_tuyet_vuc', 'cyclone-cage'],
    QUANG: ['PS_BT_QUANG', 'Thánh Quang Thiên Trận', 'thanh_quang_tran', 'sun-column'],
    AM: ['PS_BT_AM', 'Cửu U Ám Giới', 'cuu_u_am_gioi', 'void-field'],
  },
};

function createProfessionSkills() {
  return Object.entries(KITS).flatMap(([profession, kit], index) => {
    const meta = PROFESSIONS[profession];
    const base = { profession, category: 'ACTIVE', type: meta.type, scalingStat: meta.scalingStat, requiresLineOfSight: meta.lineOfSight };
    const [basicCode, basicName, basicIcon, basicRange, basicForm, basicImg] = kit.basic;
    const commonSkills = kit.skills.map(([code, name, icon, tier, satThuong, range, dienRong, mpTieuHao, hoiChieu, extra], slot) => ({
      ...base, id: 90001 + index * 100 + slot, code, name, icon, linhCan: 'ANY', tier,
      satThuong, range, dienRong, mpTieuHao, hoiChieu, ...extra,
    }));
    const signatureSkills = Object.entries(SIGNATURE_SKILLS[profession] || {}).map(([root, entry], sIdx) => {
      const [code, name, icon, tier, satThuong, range, dienRong, mpTieuHao, hoiChieu, extra] = entry;
      return {
        ...base, id: 90020 + index * 100 + sIdx, code, name, icon, linhCan: root, tier,
        satThuong, range, dienRong, mpTieuHao, hoiChieu, ...extra,
      };
    });
    const secretSkills = Object.entries(SECRET_SKILLS[profession]).map(([root, [code, name, art, vfxForm]], sIdx) => {
      const element = SECRET_ROOTS[root];
      const stats = SECRET_STATS[profession];
      return {
        ...base, id: 90040 + index * 100 + sIdx, code, name, icon: element.icon, linhCan: root, tier: SECRET_TIER,
        satThuong: element.satThuong, range: stats.range + (element.rangeBonus || 0), dienRong: stats.dienRong,
        mpTieuHao: stats.mp, hoiChieu: stats.hoiChieu, vfxForm, img: './assets/skills/bank-v1/' + art + '.png',
        ...element.extra, moTa: 'Bí truyền hệ linh căn: ' + element.note + '.',
      };
    });
    return [
      { ...base, id: 90000 + index * 100, code: basicCode, name: basicName, icon: basicIcon, img: basicImg, linhCan: 'COMMON', tier: 1,
        range: basicRange, dienRong: 0, vfxForm: basicForm, satThuong: 1, mpTieuHao: 0, hoiChieu: 2,
        moTa: 'Đòn cơ bản của nghề, tự gán ở ô 1; hệ sát thương theo linh căn (tương khắc).' },
      ...commonSkills,
      ...signatureSkills,
      ...secretSkills,
    ];
  });
}

module.exports = { PROFESSIONS, createProfessionSkills };
