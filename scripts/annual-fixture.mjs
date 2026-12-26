// Fiction written for the three-year walkthrough. Stable IDs and dates, no external files.
const prompts = [
 ['编程练习','C++ 互斥锁为什么能保护临界区？','我试过用条件变量改写线程池，请检查我的代码。','帮我找一个 C++ 多线程死锁的反例。'],
 ['岛屿手记','请帮我写一篇关于海岛灯塔的散文。','翻译这段描写海风的文字，保留原来的节奏。','怎么润色一封写给未来自己的信？'],
 ['山海路线','旅行时如何安排环岛骑行路线？','帮我规划一次带帐篷的旅行。','谢谢，旅行途中怎样准备简单的菜谱？'],
 ['数学小组','为什么求极限要先看定义域？','如何证明这个数学不等式？请帮我找反例。','帮我复习线性代数里的特征值。'],
 ['观星笔记','物理课上为什么说看星星是在看过去？','为什么星星会闪烁？用物理知识解释。','继续，给我出一道物理练习题。'],
 ['小小应用','为什么要给 Python 程序写单元测试？','我的程序编译报错了，怎么排查？','请检查这段 Python 函数的边界条件。'],
 ['第一份工作','怎么准备面试？帮我规划一份求职计划。','请帮我检查实习简历。','给我出一道面试题。'],
];
export function annualFixture() {
  const chats = prompts.map(([title],i)=>({annualDemo:true,id:'sample-'+i,title:'虚构示例 · '+title,mapping:{}, current_node:null}));
  let seq=0;
  function add(i,time,question) {
    const c = chats[i];
    c.create_time ??= time;
    for (const [role,text] of [['user',question],['assistant','这是虚构的演示回复，用于体验聊天档案和年度回顾。']]) {
      const id = 'demo-node-'+(++seq);
      const parent=c.current_node;
      if (parent) c.mapping[parent].children.push(id);
      c.mapping[id]={id,parent,children:[],message:{id,author:{role},create_time:time++,content:{content_type:'text',parts:[text]},metadata:{}}};
      c.current_node=id;
    }
    c.update_time=time;
  }
  for(let y=2024;y<=2026;y++) for(let m=0;m<12;m++) {
    const count=4+(y-2024)*2+(m*13+y)%9;
    for(let d=1;d<=count;d++) for(let k=0;k<1+(d*m+y)%4;k++) {
      const hour=[21,20,10,14,21,1,19,23,16][(d*7+m+k)%9];
      const i=(k===0 ? [3,4,1,2,5,6][Math.floor(m/3)+(y-2024)] : 1+(d+m+k)%6);
      add(i,Date.UTC(y,m,d,hour-8,(k*13+d)%60)/1000,prompts[i][1+(d+k+m)%3]);
    }
  }
  add(0, Date.UTC(2024,0,1,0,15)/1000,prompts[0][1]);
  add(0, Date.UTC(2026,10,8,12,55)/1000,prompts[0][2]);
  return chats;
}
