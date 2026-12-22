const SERIF = "'Noto Serif KR', 'Nanum Myeongjo', serif";
const WIDTH = ['23%', '33%', '44%'], PAD = ['8px 8px 8px 0', '8px', '8px 0 8px 8px'];
const cell = (j, last) => `padding: ${PAD[j]}; border-bottom: 1px solid ${last ? '#262502' : '#b6b4b2'}; font-weight: 400; text-align: left; vertical-align: top;`;

// 표가 든 안내문 지문
export const Notice = ({ text }) => (
  <div style="display: flex; flex-direction: column; gap: 12px;">
    <p style={`margin: 0; font: 700 16px/28px ${SERIF};`}>{text.title}</p>
    <p style={`margin: 0; font: 400 16px/28px ${SERIF};`}>{text.lead}</p>
    <table style={`width: 100%; border-collapse: separate; border-spacing: 0; overflow: clip; border-top: 1px solid #262502; font: 400 14px/22px ${SERIF};`}>
      <thead><tr>{text.heads.map((x, j) => (
        <th key={j} scope="col" style={`width: ${WIDTH[j]}; padding: ${PAD[j].replaceAll('8px', '7px')}; border-bottom: 1px solid #9f9e99; font-weight: 700; text-align: left; vertical-align: top;`}>{x}</th>
      ))}</tr></thead>
      <tbody>{text.rows.map((row, i) => (
        <tr key={i}>{row.map((x, j) => (j ? <td key={j} style={cell(j, i === text.rows.length - 1)}>{x}</td> : <th key={j} scope="row" style={cell(j, i === text.rows.length - 1)}>{x}</th>))}</tr>
      ))}</tbody>
    </table>
    <p style={`margin: 0; font: 400 16px/28px ${SERIF};`}>{text.note}</p>
  </div>
);
