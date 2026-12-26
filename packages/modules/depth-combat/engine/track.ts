export const labels = {
  head: '头',
  body: '躯干',
  legs: '腿',
  hand: '持械手',
  weak: '隐弱',
  shell: '未知躯壳',
};

export type Part = keyof typeof labels;
