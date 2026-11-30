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
    basic: ['NGU_HANH_MELEE', 'Ngũ Hành Kiếm', '⚔️', 3, 'slash'],
    skills: [
      ['CB_LIET_NGUYET', 'Liệt Nguyệt Trảm', '🌙', 1, 1.15, 3, 2, 6, 4, { vfxForm: 'crescent', img: './assets/skills/dao-liet-nguyet.svg', moTa: 'Chém vòng cung, quét các mục tiêu quanh đích.' }],
      ['CB_BACH_BO', 'Bách Bộ Thương', '🔱', 1, 1.3, 5, 0, 6, 4, { vfxForm: 'piercing-thrust', img: './assets/skills/thuong-bach-bo.svg', moTa: 'Đâm thẳng từ xa, sát thương đơn mục tiêu cao.' }],
      ['CB_THIET_HO', 'Thiết Hộ Thể', '🛡️', 2, 0, 1, 0, 10, 14, { effect: 'shield', effectVal: 15, thoiGianBuff: 8, moTa: 'Tạo khiên hấp thụ 15% sinh lực tối đa trong 8 giây.' }],
      ['CB_PHA_GIAP', 'Phá Giáp Kích', '🗡️', 3, 1.35, 3, 0, 10, 8, { vfxForm: 'shatter', img: './assets/skills/chuy-thiet-cot.svg', effect: 'armor_break', effectVal: 1, thoiGianBuff: 3, moTa: 'Đập vỡ giáp, mục tiêu giảm phòng thủ 3 giây.' }],
      ['CB_CHIEN_Y', 'Chiến Ý Bộc Phát', '🔥', 4, 0, 1, 0, 12, 18, { effect: 'buff_atk', effectVal: 25, thoiGianBuff: 6, moTa: 'Tăng 25% công kích trong 6 giây.' }],
      ['CB_VAN_KIEM', 'Vạn Kiếm Quy Tông', '🗡️', 5, 1.8, 4, 3, 18, 16, { vfxForm: 'mountain-slam', img: './assets/skills/bua-son-tach.svg', moTa: 'Tuyệt kỹ: vạn kiếm giáng xuống vùng rộng.' }],
    ],
  },
  ARCHER: {
    basic: ['NGU_HANH_ARCHER', 'Ngũ Hành Khí Tiễn', '🏹', 10, 'arrow'],
    skills: [
      ['CT_LIEN_CHAU', 'Liên Châu Tiễn', '🏹', 1, 1.15, 10, 0, 6, 4, { vfxForm: 'arrow-volley', img: './assets/skills/cung-lien-chau.svg', moTa: 'Bắn liên tiếp nhiều mũi tên vào mục tiêu.' }],
      ['CT_XUYEN_PHONG', 'Xuyên Phong Tiễn', '🎯', 1, 1.3, 14, 0, 6, 5, { vfxForm: 'arrow', vfxByRoot: true, img: './assets/skills/xuyen_phong_tien.svg', moTa: 'Mũi tên tầm xa, đổi dạng theo linh căn.' }],
      ['CT_PHA_GIAP', 'Phá Giáp Tiễn', '🎯', 2, 1.25, 12, 0, 10, 8, { vfxForm: 'crossbow-bolt', img: './assets/skills/no-pha-giap.svg', effect: 'armor_break', effectVal: 1, thoiGianBuff: 3, moTa: 'Tên xuyên giáp, mục tiêu giảm phòng thủ 3 giây.' }],
      ['CT_PHONG_HANH', 'Phong Hành Bộ', '💨', 3, 0, 1, 0, 10, 16, { effect: 'buff_spd', effectVal: 25, thoiGianBuff: 6, moTa: 'Tăng 25% tốc độ di chuyển trong 6 giây để giữ khoảng cách.' }],
      ['CT_TAN_HOA', 'Tán Hoa Tiễn', '🌸', 4, 1.2, 10, 2, 12, 10, { vfxForm: 'arrow-volley', moTa: 'Mưa tên tỏa ra quanh mục tiêu.' }],
      ['CT_THIEN_TIEN', 'Thiên Tiễn Vũ', '☄️', 5, 1.7, 12, 3, 18, 16, { vfxForm: 'arrow-volley', moTa: 'Tuyệt kỹ: trận mưa tên phủ vùng rộng.' }],
    ],
  },
  MAGE: {
    basic: ['NGU_HANH_MAGE', 'Ngũ Hành Khí', '🔮', 9, 'fireball'],
    skills: [
      ['PS_LINH_QUANG', 'Linh Quang Đạn', '🔮', 1, 1.2, 9, 0, 6, 4, { vfxForm: 'fireball', img: './assets/skills/linh_quang_dan.svg', moTa: 'Phóng linh đạn vào mục tiêu.' }],
      ['PS_LINH_BAO', 'Linh Bạo', '💥', 1, 1.1, 8, 2, 8, 5, { vfxForm: 'starburst', moTa: 'Nổ linh khí quanh mục tiêu.' }],
      ['PS_KET_GIOI', 'Kết Giới', '🔰', 2, 0, 1, 0, 12, 16, { effect: 'shield', effectVal: 20, thoiGianBuff: 8, moTa: 'Dựng kết giới hấp thụ 20% sinh lực tối đa trong 8 giây.' }],
      ['PS_TU_KHI', 'Tụ Khí Hồi Nguyên', '🌀', 3, 0, 1, 0, 0, 20, { effect: 'restore_mp', effectVal: 30, moTa: 'Hồi 30 linh lực.' }],
      ['PS_NGUNG_LINH', 'Ngưng Linh Trận', '🌀', 4, 1.25, 8, 3, 14, 12, { vfxForm: 'starburst', vfxByRoot: true, effect: 'slow', effectVal: 0.2, thoiGianBuff: 2, moTa: 'Trận pháp làm chậm vùng mục tiêu, đổi dạng theo linh căn.' }],
      ['PS_THIEN_DIA', 'Thiên Địa Pháp Tướng', '🌌', 5, 1.9, 9, 3, 20, 18, { vfxForm: 'starburst', vfxByRoot: true, moTa: 'Tuyệt kỹ: pháp tướng hệ linh căn giáng xuống vùng rộng.' }],
    ],
  },
};

function createProfessionSkills() {
  return Object.entries(KITS).flatMap(([profession, kit], index) => {
    const meta = PROFESSIONS[profession];
    const base = { profession, category: 'ACTIVE', type: meta.type, scalingStat: meta.scalingStat, requiresLineOfSight: meta.lineOfSight };
    const [basicCode, basicName, basicIcon, basicRange, basicForm] = kit.basic;
    return [
      { ...base, id: 90000 + index * 100, code: basicCode, name: basicName, icon: basicIcon, linhCan: 'COMMON', tier: 1,
        range: basicRange, dienRong: 0, vfxForm: basicForm, satThuong: 1, mpTieuHao: 0, hoiChieu: 2,
        moTa: 'Đòn cơ bản của nghề, tự gán ở ô 1; hệ sát thương theo linh căn (tương khắc).' },
      ...kit.skills.map(([code, name, icon, tier, satThuong, range, dienRong, mpTieuHao, hoiChieu, extra], slot) => ({
        ...base, id: 90001 + index * 100 + slot, code, name, icon, linhCan: 'ANY', tier,
        satThuong, range, dienRong, mpTieuHao, hoiChieu, ...extra,
      })),
    ];
  });
}

module.exports = { PROFESSIONS, createProfessionSkills };
