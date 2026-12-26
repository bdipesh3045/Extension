const assert=require('node:assert/strict'),parse=require('./parser.js');
const cases=[
 ['Parcel 1: 201-27-009A, SECTION 24 OUT OF 201-27-009 PER2006ROLL Parcel 2: 201-27-002B, SECTION 24 Parcel 3: 201-27-009B, SECTION 24\nParcel number: 20127009A',['20127009A','20127002B','20127009B']],
 ['Parcel number:\n00102003',['00102003']],
 ['Parcel ID: R-300.012',['R300.012']],
 ['APN # 12345, 12346 & 12347',['12345','12346','12347']],
 ['Tax ID: 99123',['99123']],
 ['MLS# 7009669, 120 Acres, ZIP 85928, Section 24 T14N R17E',[]],
 ['Annual tax amount: $3,000. 3 parcels included',[]],
 ['Parcel #: 001-020-A',['001020A']],
 ['Parcel number: 201-27-009-A\nAPN: 20127009A',['20127009A']],
 ['Parcel Number: 061 B 094',['061B094']],
 ['Parcel number: 12 B 094\nZoning: R1',['12B094']],
 ['Parcel ID: 061 - B - 094',['061B094']],
 ['APN: AB 061 0094-00',['AB061009400']],
 ['Parcel Number: 061 B 094, 061 B 095 and 061 B 096',['061B094','061B095','061B096']],
 ['Parcel 1: 061 B 094 Parcel 2: 061 B 095',['061B094','061B095']],
 ['Parcel Number: 061 B 094\nAPN: 061-B-094',['061B094']],
 ['APN 123-45-678 5 acres near town',['12345678']],
 ['APN: 123-45-678 Lot 5',['12345678']],
 ['APN: 207-32-137 207-32-138',['20732137']]
];
for(const [s,expected] of cases)assert.deepEqual(parse(s),expected,s);
console.log(cases.length+' parser checks passed');
const state=require('./state.js');
for(const [input,expected] of [['Heber, AZ 85928','az'],['Monroe, Louisiana','la'],['Canton, tx 75103-1234','tx'],['Star City, AR ,71667','ar'],['Washington, DC 20001','dc'],['https://www.zillow.com/homedetails/Heber-AZ-85928/123_zpid/','az'],['Unknown',null]]){
 assert.equal(state(input)?.path??null,expected?'/us/'+expected:null);
}
assert.equal(state('','Heber, AZ 85928\nAPN: 12345').path,'/us/az');
console.log('8 state checks passed');
const county=state.county;
assert.equal(county('County: Navajo').slug,'navajo');
assert.equal(county('County/parish: San Diego County').slug,'san-diego');
assert.equal(county('Ouachita Parish').name,'Ouachita Parish');
assert.equal(county('Heber, AZ 85928'),null);
assert.equal(county('Apache County\nNavajo County'),null);
assert.equal(county('County Road 123'),null);
console.log('6 county checks passed');
